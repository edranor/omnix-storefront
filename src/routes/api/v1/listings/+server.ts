// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { json, type RequestHandler } from '@sveltejs/kit';
import { desc, eq } from 'drizzle-orm';
import { AdapterRegistry } from '$lib/server/adapters/AdapterRegistry';
import type { ListingPayload } from '$lib/server/adapters/StoreAdapter';
import { verifyBearerToken } from '$lib/server/auth/apiAuth';
import { getDb } from '$lib/server/db';
import {
	customerAddresses,
	customerSessions,
	customers,
	emailVerificationCodes,
	listings,
	orderItems,
	orders,
	syncEvents
} from '$lib/server/db/schema';
import { createUlid } from '$lib/server/utils/ulid';
import { slugify, deriveListingSlug } from '$lib/utils/slug';
import { getDisplayFaceValue, formatNumismaticTitle } from '$lib/utils/numismatics';
import { invalidateCatalogCache } from '$lib/server/catalogCache';
import { clearBackofficeHeartbeat, invalidateSlowMetricsCache } from '$lib/server/metrics';
import { getPublicStorefrontUrl } from '$lib/server/url';

export const GET: RequestHandler = async ({ request, platform, url }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	const db = getDb();
	const statusParam = url.searchParams.get('status')?.toUpperCase();
	const rows = (statusParam && statusParam !== 'ALL')
		? db
				.select()
				.from(listings)
				.where(eq(listings.status, statusParam))
				.orderBy(desc(listings.updatedAt))
				.all()
		: db.select().from(listings).orderBy(desc(listings.updatedAt)).all();

	const baseUrl = getPublicStorefrontUrl(request);

	return json({
		listings: rows.map((r) => {
			const item = JSON.parse(r.itemJson);
			if (item?.title) {
				item.title = formatNumismaticTitle(item.title, item.countryName) || item.title;
			}
			return {
				storefrontListingId: r.id,
				inventoryItemId: r.inventoryItemId,
				sku: r.sku || item?.sku || null,
				status: r.status,
				targetChannel: r.targetChannel,
				showcaseUrl: `${baseUrl}/item/${r.slug || r.id}`,
				channelResult: {
					channel: r.targetChannel,
					externalListingId: r.externalListingId,
					externalUrl: r.externalUrl
				},
				pricing: JSON.parse(r.pricingJson),
				item,
				createdAt: r.createdAt,
				updatedAt: r.updatedAt
			};
		})
	});
};

export const POST: RequestHandler = async ({ request, platform, url }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	const isQueueMode = url.searchParams.get('mode')?.toLowerCase() === 'queue';

	let payload: ListingPayload;
	try {
		payload = await request.json();
	} catch {
		return json({ error: 'Bad Request', message: 'Invalid JSON body' }, { status: 400 });
	}

	if (!payload.inventoryItemId || !payload.pricing || !payload.item?.title) {
		return json(
			{
				error: 'Bad Request',
				message: 'Missing required fields: inventoryItemId, pricing, item.title'
			},
			{ status: 400 }
		);
	}

	if (!payload.item.faceValueInscription) {
		const inferred = getDisplayFaceValue(payload.item);
		if (inferred && inferred !== payload.item.title) {
			payload.item.faceValueInscription = inferred;
		}
	}

	const sku = payload.sku || payload.item.sku || null;
	if (sku && !payload.item.sku) {
		payload.item.sku = sku;
	}

	const targetChannel = (payload.targetChannel || 'showcase').toLowerCase();
	const adapter = AdapterRegistry.getAdapter(targetChannel);
	if (!adapter) {
		return json(
			{
				error: 'Bad Request',
				message: `Unknown targetChannel "${payload.targetChannel}". Supported channels: ebay, colnect, showcase`
			},
			{ status: 400 }
		);
	}

	const db = getDb();
	const existing = db
		.select()
		.from(listings)
		.where(eq(listings.inventoryItemId, payload.inventoryItemId))
		.get();

	const storefrontListingId = existing?.id || createUlid('lst_');
	payload.storefrontListingId = storefrontListingId;

	let channelResult;
	if (isQueueMode) {
		channelResult = {
			channel: targetChannel,
			externalListingId: existing?.externalListingId ?? storefrontListingId,
			externalUrl:
				existing?.externalUrl ?? `${getPublicStorefrontUrl(request)}/item/${storefrontListingId}`
		};
	} else {
		try {
			if (existing && existing.externalListingId && existing.targetChannel === targetChannel) {
				channelResult = await adapter.updateListing(existing.externalListingId, payload);
			} else {
				channelResult = await adapter.publishListing(payload);
			}
		} catch (err) {
			const errMsg = err instanceof Error ? err.message : 'Adapter publication error';
			const now = new Date().toISOString();
			db.insert(syncEvents)
				.values({
					eventId: createUlid('evt_'),
					timestamp: now,
					type: 'LISTING_ERROR',
					inventoryItemId: payload.inventoryItemId,
					channel: targetChannel,
					externalListingId: null,
					payloadJson: JSON.stringify({
						errorDetails: { code: 'ADAPTER_PUBLISH_FAILED', message: errMsg }
					}),
					acknowledgedAt: null
				})
				.run();

			return json({ error: 'Unprocessable Entity', message: errMsg }, { status: 422 });
		}
	}

	const now = new Date().toISOString();
	const baseSlug = payload.slug || deriveListingSlug(payload.item) || slugify(payload.item.title) || storefrontListingId;
	payload.item.title = formatNumismaticTitle(payload.item.title, payload.item.countryName) || payload.item.title;
	let uniqueSlug = baseSlug;
	const slugConflict = db.select().from(listings).where(eq(listings.slug, uniqueSlug)).get();
	if (slugConflict && slugConflict.id !== storefrontListingId) {
		uniqueSlug = `${baseSlug}-${storefrontListingId.slice(-6).toLowerCase()}`;
	}

	const listingStatus = isQueueMode
		? 'QUEUED'
		: ((payload.status as 'ACTIVE' | 'SOLD' | 'ENDED' | 'RESERVED' | 'QUEUED') || 'ACTIVE');

	if (existing) {
		db.update(listings)
			.set({
				slug: uniqueSlug,
				sku,
				status: listingStatus,
				targetChannel,
				externalListingId: channelResult.externalListingId,
				externalUrl: channelResult.externalUrl,
				askingPrice: Number(payload.pricing.askingPrice),
				currency: payload.pricing.currency || 'GBP',
				pricingJson: JSON.stringify(payload.pricing),
				itemJson: JSON.stringify(payload.item),
				updatedAt: now
			})
			.where(eq(listings.id, storefrontListingId))
			.run();
	} else {
		db.insert(listings)
			.values({
				id: storefrontListingId,
				inventoryItemId: payload.inventoryItemId,
				slug: uniqueSlug,
				sku,
				status: listingStatus,
				targetChannel,
				externalListingId: channelResult.externalListingId,
				externalUrl: channelResult.externalUrl,
				askingPrice: Number(payload.pricing.askingPrice),
				currency: payload.pricing.currency || 'GBP',
				pricingJson: JSON.stringify(payload.pricing),
				itemJson: JSON.stringify(payload.item),
				createdAt: now,
				updatedAt: now
			})
			.run();
	}

	invalidateCatalogCache();

	const baseUrl = getPublicStorefrontUrl(request);

	return json(
		{
			storefrontListingId,
			inventoryItemId: payload.inventoryItemId,
			sku,
			slug: uniqueSlug,
			status: listingStatus,
			showcaseUrl: `${baseUrl}/item/${uniqueSlug}`,
			channelResult
		},
		{ status: 201 }
	);
};

export const DELETE: RequestHandler = async ({ request, platform, url }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	const db = getDb();
	const purge = url.searchParams.get('purge') === 'true';
	const purgeOrders = url.searchParams.get('purgeOrders') === 'true';
	const purgeCustomers = url.searchParams.get('purgeCustomers') === 'true';
	const now = new Date().toISOString();

	const activeRows = db.select().from(listings).all();
	for (const row of activeRows) {
		if (row.externalListingId && row.status !== 'ENDED' && row.status !== 'SOLD') {
			const adapter = AdapterRegistry.getAdapter(row.targetChannel);
			if (adapter) {
				try {
					await adapter.endListing(row.externalListingId, 'WITHDRAWN');
				} catch {
					// Continue clearing even if adapter withdrawal fails
				}
			}
		}
	}

	const { clearedOrdersCount, clearedCustomersCount } = db.transaction((tx) => {
		if (purge) {
			tx.delete(listings).run();
			tx.delete(syncEvents).run();
		} else {
			tx.update(listings)
				.set({
					status: 'ENDED',
					updatedAt: now
				})
				.run();
		}

		let ordersDeleted = 0;
		if (purgeOrders) {
			tx.delete(orderItems).run();
			const delOrders = tx.delete(orders).run();
			ordersDeleted = Number(delOrders.changes ?? 0);
		}

		let customersDeleted = 0;
		if (purgeCustomers) {
			tx.delete(customerAddresses).run();
			tx.delete(customerSessions).run();
			tx.delete(emailVerificationCodes).run();
			const delCust = tx.delete(customers).run();
			customersDeleted = Number(delCust.changes ?? 0);
		}

		return {
			clearedOrdersCount: ordersDeleted,
			clearedCustomersCount: customersDeleted
		};
	});

	if (purge) {
		clearBackofficeHeartbeat(db);
	}

	invalidateCatalogCache();
	invalidateSlowMetricsCache();

	return json({
		clearedCount: activeRows.length,
		clearedOrdersCount,
		clearedCustomersCount,
		status: purge ? 'PURGED' : 'ENDED',
		timestamp: now
	});
};
