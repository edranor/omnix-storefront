// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { json } from '@sveltejs/kit';
import { AdapterRegistry } from '$lib/server/adapters/AdapterRegistry';
import { getDb } from '$lib/server/db';
import { getStorefrontHealthMetrics } from '$lib/server/metrics';

export async function createHealthTelemetryResponse(url?: URL): Promise<Response> {
	const db = getDb();
	const forceRefresh = url?.searchParams?.get('refresh') === 'true';
	const metrics = getStorefrontHealthMetrics(db, { forceRefreshSlowMetrics: forceRefresh });
	const capabilities = await AdapterRegistry.getAllCapabilities();

	return json(
		{
			status: 'ok',
			healthStatus: metrics.integrity.overallStatus,
			service: 'omnix-storefront',
			version: '1.0.0',
			timestamp: new Date().toISOString(),
			listingCount: metrics.catalog.totalListedCount,
			adapters: capabilities.map((c) => ({
				adapterId: c.adapterId,
				displayName: c.displayName,
				isConfigured: c.isConfigured
			})),
			metrics
		},
		{
			headers: {
				'Cache-Control': 'no-store, no-cache, must-revalidate'
			}
		}
	);
}
