// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { RequestHandler } from '@sveltejs/kit';
import { verifyBearerToken } from '$lib/server/auth/apiAuth';
import { subscribeSyncStream, type SyncStreamMessage } from '$lib/server/syncStream';

export const GET: RequestHandler = async ({ request, platform }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	const encoder = new TextEncoder();
	let unsubscribe: (() => void) | null = null;
	let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

	const stream = new ReadableStream({
		start(controller) {
			const send = (msg: SyncStreamMessage) => {
				try {
					controller.enqueue(
						encoder.encode(`event: sync\ndata: ${JSON.stringify(msg)}\n\n`)
					);
				} catch {
					// Stream closed
				}
			};

			// Initial connection acknowledgement
			send({ type: 'PING', timestamp: new Date().toISOString() });

			unsubscribe = subscribeSyncStream(send);

			heartbeatTimer = setInterval(() => {
				send({ type: 'PING', timestamp: new Date().toISOString() });
			}, 20_000);
		},
		cancel() {
			if (unsubscribe) {
				unsubscribe();
				unsubscribe = null;
			}
			if (heartbeatTimer) {
				clearInterval(heartbeatTimer);
				heartbeatTimer = null;
			}
		}
	});

	return new Response(stream, {
		headers: {
			'Content-Type': 'text/event-stream',
			'Cache-Control': 'no-cache, no-transform',
			Connection: 'keep-alive',
			'X-Accel-Buffering': 'no'
		}
	});
};
