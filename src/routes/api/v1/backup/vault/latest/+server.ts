// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { json, type RequestHandler } from '@sveltejs/kit';
import { verifyBearerToken } from '$lib/server/auth/apiAuth';
import { VaultStore } from '$lib/server/storage/VaultStore';

export const GET: RequestHandler = async ({ request, platform }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	const latest = VaultStore.getLatest();
	if (!latest) {
		return json(
			{ error: 'Not Found', message: 'No backup archive is currently stored in the vault' },
			{ status: 404 }
		);
	}

	const headers: Record<string, string> = {
		'Content-Type': 'application/octet-stream',
		'Content-Length': String(latest.bytes.byteLength),
		'X-Backup-Sha256': latest.meta.sha256,
		'Cache-Control': 'no-store'
	};
	if (latest.meta.keyFingerprint) {
		headers['X-Backup-Key-Fingerprint'] = latest.meta.keyFingerprint;
	}

	return new Response(Buffer.from(latest.bytes), {
		status: 200,
		headers
	});
};
