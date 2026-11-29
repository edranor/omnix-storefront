// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { json, type RequestHandler } from '@sveltejs/kit';
import { verifyBearerToken } from '$lib/server/auth/apiAuth';
import { ImageStore } from '$lib/server/storage/ImageStore';

export const POST: RequestHandler = async ({ request, platform }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	let body: { hashes?: unknown };
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Bad Request', message: 'Invalid JSON body' }, { status: 400 });
	}

	if (!Array.isArray(body.hashes)) {
		return json(
			{ error: 'Bad Request', message: 'Expected {"hashes": string[]}' },
			{ status: 400 }
		);
	}

	const hashes = body.hashes.filter((h): h is string => typeof h === 'string');
	const missing = ImageStore.checkMissingHashes(hashes);

	return json({ missing });
};
