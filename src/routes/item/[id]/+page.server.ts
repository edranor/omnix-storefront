// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { error } from '@sveltejs/kit';
import { and, desc, eq, or } from 'drizzle-orm';
import type { PageServerLoad } from './$types';
import type { ListingItemDetails, ListingPricing } from '$lib/server/adapters/StoreAdapter';
import { getDb } from '$lib/server/db';
import { listings, syncEvents } from '$lib/server/db/schema';
import { formatNumismaticTitle } from '$lib/utils/numismatics';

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

	if (!row || row.status === 'ENDED' || row.status === 'QUEUED') {
		throw error(404, 'Collectible listing not found or withdrawn');
	}

	const pricing = JSON.parse(row.pricingJson) as ListingPricing;
	const item = JSON.parse(row.itemJson) as ListingItemDetails;
	if (item.title) {
		item.title = formatNumismaticTitle(item.title, item.countryName);
	}

	let reservedAt: string | null = row.status === 'RESERVED' ? row.updatedAt : null;
	let holdDurationDays = 7;

	if (row.status === 'RESERVED') {
		const latestReserveEvent = db
			.select()
			.from(syncEvents)
			.where(
				and(
					eq(syncEvents.inventoryItemId, row.inventoryItemId),
					eq(syncEvents.type, 'ITEM_RESERVED')
				)
			)
			.orderBy(desc(syncEvents.timestamp))
			.get();

		if (latestReserveEvent) {
			reservedAt = latestReserveEvent.timestamp || row.updatedAt;
			try {
				const parsed = JSON.parse(latestReserveEvent.payloadJson);
				if (typeof parsed?.inquiryDetails?.holdDurationDays === 'number') {
					holdDurationDays = parsed.inquiryDetails.holdDurationDays;
				}
			} catch {
				// use default 7 days
			}
		}
	}

	return {
		listing: {
			id: row.id,
			slug: row.slug || row.id,
			sku: row.sku,
			inventoryItemId: row.inventoryItemId,
			status: row.status,
			targetChannel: row.targetChannel,
			externalListingId: row.externalListingId,
			externalUrl: row.externalUrl,
			askingPrice: row.askingPrice,
			currency: row.currency,
			pricing,
			item,
			reservedAt,
			holdDurationDays,
			createdAt: row.createdAt,
			updatedAt: row.updatedAt
		}
	};
};
