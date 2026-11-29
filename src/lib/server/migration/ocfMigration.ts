// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { json } from '@sveltejs/kit';
import { verifyBearerToken } from '$lib/server/auth/apiAuth';
import { getDb } from '$lib/server/db';
import { invalidateSlowMetricsCache } from '$lib/server/metrics';
import { notifyBackofficeSync } from '$lib/server/syncStream';
import { importOcfPayload } from './ocfImporter';
import { isSupportedOcfPayload } from './ocfNormalizer';

export async function handleOcfMigrationPost(
	request: Request,
	platformEnv?: Record<string, unknown>
): Promise<Response> {
	const auth = verifyBearerToken(request, platformEnv);
	if (!auth.valid) {
		return auth.errorResponse!;
	}

	let parsedBody: unknown;
	try {
		parsedBody = await request.json();
	} catch {
		return json({ error: 'Invalid JSON payload' }, { status: 400 });
	}

	if (!isSupportedOcfPayload(parsedBody)) {
		return json(
			{ error: 'Unsupported format. Expected omnix_common_v1 or omnix_catalog_v1.' },
			{ status: 400 }
		);
	}

	const db = getDb();
	const summary = importOcfPayload(db, parsedBody);

	invalidateSlowMetricsCache();
	notifyBackofficeSync('ORDER_UPDATED');

	return json({
		status: 'IMPORTED',
		format: 'omnix_common_v1',
		...summary
	});
}
