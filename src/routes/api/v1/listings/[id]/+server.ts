// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { json, type RequestHandler } from '@sveltejs/kit';
import { eq, or } from 'drizzle-orm';
import { AdapterRegistry } from '$lib/server/adapters/AdapterRegistry';
import type { ListingPayload } from '$lib/server/adapters/StoreAdapter';
import { verifyBearerToken } from '$lib/server/auth/apiAuth';
import { getDb } from '$lib/server/db';
import { listings } from '$lib/server/db/schema';
import { slugify, deriveListingSlug } from '$lib/utils/slug';
import { formatNumismaticTitle } from '$lib/utils/numismatics';
import { getPublicStorefrontUrl } from '$lib/server/url';
import { invalidateCatalogCache } from '$lib/server/catalogCache';

function findListingByIdOrInventoryId(idParam: string) {
	const db = getDb();
	return db
		.select()
		.from(listings)
		.where(
			or(
				eq(listings.id, idParam),
				eq(listings.inventoryItemId, idParam),
				eq(listings.slug, idParam)
			)
		)
		.get();
}

export const GET: RequestHandler = async ({ request, platform, params }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	const row = findListingByIdOrInventoryId(params.id || '');
	if (!row) {
		return json({ error: 'Not Found', message: 'Listing not found' }, { status: 404 });
	}

	const baseUrl = getPublicStorefrontUrl(request);

	const item = JSON.parse(row.itemJson);
	if (item?.title) {
		item.title = formatNumismaticTitle(item.title, item.countryName) || item.title;
	}

	return json({
		storefrontListingId: row.id,
		inventoryItemId: row.inventoryItemId,
		sku: row.sku || item?.sku || null,
		slug: row.slug || row.id,
		status: row.status,
		showcaseUrl: `${baseUrl}/item/${row.slug || row.id}`,
		channelResult: {
			channel: row.targetChannel,
			externalListingId: row.externalListingId,
			externalUrl: row.externalUrl
		},
		pricing: JSON.parse(row.pricingJson),
		item,
		createdAt: row.createdAt,
		updatedAt: row.updatedAt
	});
};

export const PUT: RequestHandler = async ({ request, platform, params }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	const existing = findListingByIdOrInventoryId(params.id || '');
	if (!existing) {
		return json({ error: 'Not Found', message: 'Listing not found' }, { status: 404 });
	}

	let body: Partial<ListingPayload> & { status?: 'ACTIVE' | 'SOLD' | 'ENDED' | 'RESERVED' | 'QUEUED' };
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Bad Request', message: 'Invalid JSON body' }, { status: 400 });
	}

	const currentPricing = JSON.parse(existing.pricingJson);
	const currentItem = JSON.parse(existing.itemJson);

	const nextPricing = body.pricing ? { ...currentPricing, ...body.pricing } : currentPricing;
	const nextItem = body.item ? { ...currentItem, ...body.item } : currentItem;
	const nextSku =
		body.sku !== undefined
			? body.sku || null
			: body.item?.sku || existing.sku || nextItem?.sku || null;
	if (nextSku && nextItem && !nextItem.sku) {
		nextItem.sku = nextSku;
	}
	const nextChannel = (body.targetChannel || existing.targetChannel).toLowerCase();
	const nextStatus = body.status || existing.status;

	const adapter = AdapterRegistry.getAdapter(nextChannel);
	if (!adapter) {
		return json(
			{ error: 'Bad Request', message: `Unsupported targetChannel "${nextChannel}"` },
			{ status: 400 }
		);
	}

	const fullPayload: ListingPayload = {
		inventoryItemId: existing.inventoryItemId,
		targetChannel: nextChannel,
		pricing: nextPricing,
		item: nextItem,
		sku: nextSku ?? undefined,
		storefrontListingId: existing.id
	};

	const channelResult = await adapter.updateListing(
		existing.externalListingId || existing.id,
		fullPayload
	);

	const now = new Date().toISOString();
	const db = getDb();
	const baseSlug =
		body.slug || (body.item ? deriveListingSlug(body.item) : existing.slug) || (body.item?.title ? slugify(body.item.title) : existing.slug) || existing.id;
	if (nextItem?.title) {
		nextItem.title = formatNumismaticTitle(nextItem.title, nextItem.countryName) || nextItem.title;
	}
	let uniqueSlug = baseSlug;
	const slugConflict = db.select().from(listings).where(eq(listings.slug, uniqueSlug)).get();
	if (slugConflict && slugConflict.id !== existing.id) {
		uniqueSlug = `${baseSlug}-${existing.id.slice(-6).toLowerCase()}`;
	}

	db.update(listings)
		.set({
			slug: uniqueSlug,
			sku: nextSku,
			status: nextStatus,
			targetChannel: nextChannel,
			externalListingId: channelResult.externalListingId,
			externalUrl: channelResult.externalUrl,
			askingPrice: Number(nextPricing.askingPrice),
			currency: nextPricing.currency || existing.currency,
			pricingJson: JSON.stringify(nextPricing),
			itemJson: JSON.stringify(nextItem),
			updatedAt: now
		})
		.where(eq(listings.id, existing.id))
		.run();

	invalidateCatalogCache();

	const baseUrl = getPublicStorefrontUrl(request);

	return json({
		storefrontListingId: existing.id,
		inventoryItemId: existing.inventoryItemId,
		sku: nextSku,
		slug: uniqueSlug,
		status: nextStatus,
		showcaseUrl: `${baseUrl}/item/${uniqueSlug}`,
		channelResult
	});
};

export const DELETE: RequestHandler = async ({ request, platform, params, url }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	const existing = findListingByIdOrInventoryId(params.id || '');
	if (!existing) {
		return json({ error: 'Not Found', message: 'Listing not found' }, { status: 404 });
	}

	const adapter = AdapterRegistry.getAdapter(existing.targetChannel);
	if (adapter && existing.externalListingId) {
		await adapter.endListing(existing.externalListingId, 'WITHDRAWN');
	}

	const now = new Date().toISOString();
	const db = getDb();
	const purge = url.searchParams.get('purge') === 'true';

	if (purge) {
		db.delete(listings).where(eq(listings.id, existing.id)).run();
	} else {
		db.update(listings)
			.set({
				status: 'ENDED',
				updatedAt: now
			})
			.where(eq(listings.id, existing.id))
			.run();
	}

	invalidateCatalogCache();

	return json({
		storefrontListingId: existing.id,
		inventoryItemId: existing.inventoryItemId,
		status: purge ? 'DELETED' : 'ENDED',
		withdrawnAt: now
	});
};
