// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { json, type RequestHandler } from '@sveltejs/kit';
import { verifyBearerToken } from '$lib/server/auth/apiAuth';
import {
	MAX_VAULT_BYTES,
	VaultStore,
	VaultValidationError
} from '$lib/server/storage/VaultStore';

export const PUT: RequestHandler = async ({ request, platform }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	const contentLengthRaw = request.headers.get('content-length');
	if (contentLengthRaw) {
		const contentLength = Number.parseInt(contentLengthRaw, 10);
		if (Number.isFinite(contentLength) && contentLength > MAX_VAULT_BYTES) {
			return json(
				{ error: 'Payload Too Large', message: 'Backup archive exceeds 64 MB maximum' },
				{ status: 413 }
			);
		}
	}

	try {
		const bytes = new Uint8Array(await request.arrayBuffer());
		const expectedSha256 = request.headers.get('x-backup-sha256') ?? undefined;
		const keyFingerprint = request.headers.get('x-backup-key-fingerprint') ?? undefined;
		const result = VaultStore.storeSnapshot(bytes, expectedSha256, keyFingerprint);
		return json(result, { status: 200 });
	} catch (err) {
		if (err instanceof VaultValidationError) {
			return json(
				{
					error: err.status === 413 ? 'Payload Too Large' : 'Bad Request',
					message: err.message
				},
				{ status: err.status }
			);
		}
		return json(
			{
				error: 'Internal Server Error',
				message: err instanceof Error ? err.message : 'Failed to store backup vault snapshot'
			},
			{ status: 500 }
		);
	}
};
