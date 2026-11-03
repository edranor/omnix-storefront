import { json, type RequestHandler } from '@sveltejs/kit';
import { AdapterRegistry } from '$lib/server/adapters/AdapterRegistry';
import { verifyBearerToken } from '$lib/server/auth/apiAuth';
import { getDb } from '$lib/server/db';
import { listings } from '$lib/server/db/schema';

export const GET: RequestHandler = async ({ request, platform }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	const db = getDb();
	const activeRows = db.select().from(listings).all();
	const capabilities = await AdapterRegistry.getAllCapabilities();

	return json({
		status: 'ok',
		service: 'omnix-storefront',
		version: '1.0.0',
		timestamp: new Date().toISOString(),
		listingCount: activeRows.length,
		adapters: capabilities.map((c) => ({
			adapterId: c.adapterId,
			displayName: c.displayName,
			isConfigured: c.isConfigured
		}))
	});
};
