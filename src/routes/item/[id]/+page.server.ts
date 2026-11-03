import { error } from '@sveltejs/kit';
import { eq, or } from 'drizzle-orm';
import type { PageServerLoad } from './$types';
import type { ListingItemDetails, ListingPricing } from '$lib/server/adapters/StoreAdapter';
import { getDb } from '$lib/server/db';
import { listings } from '$lib/server/db/schema';

export const load: PageServerLoad = async ({ params }) => {
	const db = getDb();
	const row = db
		.select()
		.from(listings)
		.where(
			or(
				eq(listings.slug, params.id),
				eq(listings.id, params.id),
				eq(listings.inventoryItemId, params.id)
			)
		)
		.get();

	if (!row || row.status === 'ENDED') {
		throw error(404, 'Collectible listing not found or withdrawn');
	}

	const pricing = JSON.parse(row.pricingJson) as ListingPricing;
	const item = JSON.parse(row.itemJson) as ListingItemDetails;

	return {
		listing: {
			id: row.id,
			slug: row.slug || row.id,
			inventoryItemId: row.inventoryItemId,
			status: row.status,
			targetChannel: row.targetChannel,
			externalListingId: row.externalListingId,
			externalUrl: row.externalUrl,
			askingPrice: row.askingPrice,
			currency: row.currency,
			pricing,
			item,
			createdAt: row.createdAt,
			updatedAt: row.updatedAt
		}
	};
};
