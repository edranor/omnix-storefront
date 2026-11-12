import { json, type RequestHandler } from '@sveltejs/kit';
import { AdapterRegistry } from '$lib/server/adapters/AdapterRegistry';
import { verifyBearerToken } from '$lib/server/auth/apiAuth';
import { getDb } from '$lib/server/db';
import { getStorefrontHealthMetrics } from '$lib/server/metrics';

export const GET: RequestHandler = async ({ request, platform, url }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined, { allowPulseToken: true });
	if (!auth.valid) return auth.errorResponse!;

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
};
