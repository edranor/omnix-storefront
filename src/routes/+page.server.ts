import { desc, eq } from 'drizzle-orm';
import type { PageServerLoad } from './$types';
import type { ListingItemDetails, ListingPricing } from '$lib/server/adapters/StoreAdapter';
import { getDb } from '$lib/server/db';
import { listings } from '$lib/server/db/schema';

export const load: PageServerLoad = async ({ url }) => {
	const db = getDb();
	// Always enforce that only active (available) inventory is visible to storefront buyers
	const rows = db
		.select()
		.from(listings)
		.where(eq(listings.status, 'ACTIVE'))
		.orderBy(desc(listings.updatedAt))
		.all();

	const initialCategory = (url.searchParams.get('category') || 'ALL').toUpperCase();
	const initialCountry = url.searchParams.get('country') || 'ALL';
	const initialQuery = url.searchParams.get('q') || '';

	const catalog = rows.map((r) => ({
		id: r.id,
		slug: r.slug || r.id,
		inventoryItemId: r.inventoryItemId,
		status: r.status,
		targetChannel: r.targetChannel,
		externalListingId: r.externalListingId,
		externalUrl: r.externalUrl,
		askingPrice: r.askingPrice,
		currency: r.currency,
		pricing: JSON.parse(r.pricingJson) as ListingPricing,
		item: JSON.parse(r.itemJson) as ListingItemDetails,
		updatedAt: r.updatedAt
	}));

	return {
		catalog,
		initialCategory,
		initialCountry,
		initialQuery
	};
};
