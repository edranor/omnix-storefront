// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { json, type RequestHandler } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { AdapterRegistry } from '$lib/server/adapters/AdapterRegistry';
import type { ListingPayload } from '$lib/server/adapters/StoreAdapter';
import { verifyBearerToken } from '$lib/server/auth/apiAuth';
import { getDb } from '$lib/server/db';
import { listings, syncEvents } from '$lib/server/db/schema';
import { createUlid } from '$lib/server/utils/ulid';
import { slugify, deriveListingSlug } from '$lib/utils/slug';
import { getDisplayFaceValue, formatNumismaticTitle } from '$lib/utils/numismatics';
import { getPublicStorefrontUrl } from '$lib/server/url';
import { invalidateCatalogCache } from '$lib/server/catalogCache';

export const POST: RequestHandler = async ({ request, platform }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	let rawBody: unknown;
	try {
		rawBody = await request.json();
	} catch {
		return json({ error: 'Bad Request', message: 'Invalid JSON body' }, { status: 400 });
	}

	const parsed = rawBody as { listings?: ListingPayload[] } | ListingPayload[];
	const batchItems: ListingPayload[] | null = Array.isArray(parsed)
		? parsed
		: Array.isArray(parsed?.listings)
			? parsed.listings
			: null;

	if (!batchItems) {
		return json(
			{
				error: 'Bad Request',
				message: 'Expected a JSON array of listing payloads or an object with a "listings" array'
			},
			{ status: 400 }
		);
	}

	const db = getDb();
	const baseUrl = getPublicStorefrontUrl(request);
	const now = new Date().toISOString();

	interface ValidOp {
		storefrontListingId: string;
		inventoryItemId: string;
		uniqueSlug: string;
		listingStatus: 'ACTIVE' | 'SOLD' | 'ENDED' | 'RESERVED' | 'QUEUED';
		targetChannel: string;
		channelResult: {
			channel: string;
			externalListingId?: string;
			externalUrl?: string;
		};
		sku: string | null;
		askingPrice: number;
		currency: string;
		pricingJson: string;
		itemJson: string;
		isUpdate: boolean;
	}

	const validOps: ValidOp[] = [];
	const errors: Array<{ inventoryItemId?: string; error: string }> = [];
	const assignedSlugs = new Set<string>();
	const seenInventoryIds = new Set<string>();

	for (const payload of batchItems) {
		if (!payload.inventoryItemId || !payload.pricing || !payload.item?.title) {
			errors.push({
				inventoryItemId: payload.inventoryItemId,
				error: 'Missing required fields: inventoryItemId, pricing, item.title'
			});
			continue;
		}

		const askingPrice = Number(payload.pricing.askingPrice);
		if (!Number.isFinite(askingPrice) || askingPrice < 0) {
			errors.push({
				inventoryItemId: payload.inventoryItemId,
				error: 'Invalid pricing.askingPrice: expected a non-negative finite number'
			});
			continue;
		}

		if (seenInventoryIds.has(payload.inventoryItemId)) {
			errors.push({
				inventoryItemId: payload.inventoryItemId,
				error: 'Duplicate inventoryItemId in batch payload'
			});
			continue;
		}
		seenInventoryIds.add(payload.inventoryItemId);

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
			errors.push({
				inventoryItemId: payload.inventoryItemId,
				error: `Unknown targetChannel "${payload.targetChannel}". Supported: ebay, colnect, showcase`
			});
			continue;
		}

		const existing = db
			.select()
			.from(listings)
			.where(eq(listings.inventoryItemId, payload.inventoryItemId))
			.get();

		const storefrontListingId = existing?.id || createUlid('lst_');
		payload.storefrontListingId = storefrontListingId;

		let channelResult;
		try {
			if (existing && existing.externalListingId && existing.targetChannel === targetChannel) {
				channelResult = await adapter.updateListing(existing.externalListingId, payload);
			} else {
				channelResult = await adapter.publishListing(payload);
			}
		} catch (err) {
			const errMsg = err instanceof Error ? err.message : 'Adapter publication error';
			errors.push({
				inventoryItemId: payload.inventoryItemId,
				error: errMsg
			});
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
			continue;
		}

		const baseSlug = payload.slug || deriveListingSlug(payload.item) || slugify(payload.item.title) || storefrontListingId;
		payload.item.title = formatNumismaticTitle(payload.item.title, payload.item.countryName) || payload.item.title;
		let uniqueSlug = baseSlug;
		const slugConflict = db.select().from(listings).where(eq(listings.slug, uniqueSlug)).get();
		if ((slugConflict && slugConflict.id !== storefrontListingId) || assignedSlugs.has(uniqueSlug)) {
			uniqueSlug = `${baseSlug}-${storefrontListingId.slice(-6).toLowerCase()}`;
		}
		let counter = 1;
		while (
			assignedSlugs.has(uniqueSlug) ||
			(() => {
				const c = db.select().from(listings).where(eq(listings.slug, uniqueSlug)).get();
				return Boolean(c && c.id !== storefrontListingId);
			})()
		) {
			uniqueSlug = `${baseSlug}-${storefrontListingId.slice(-6).toLowerCase()}-${counter++}`;
		}
		assignedSlugs.add(uniqueSlug);

		const listingStatus =
			(payload.status as 'ACTIVE' | 'SOLD' | 'ENDED' | 'RESERVED' | 'QUEUED') || 'ACTIVE';

		validOps.push({
			storefrontListingId,
			inventoryItemId: payload.inventoryItemId,
			uniqueSlug,
			listingStatus,
			targetChannel,
			channelResult,
			sku,
			askingPrice,
			currency: payload.pricing.currency || 'GBP',
			pricingJson: JSON.stringify(payload.pricing),
			itemJson: JSON.stringify(payload.item),
			isUpdate: Boolean(existing)
		});
	}

	// Atomic SQLite Transaction for all valid listings in the batch
	db.transaction((tx) => {
		for (const op of validOps) {
			if (op.isUpdate) {
				tx.update(listings)
					.set({
						slug: op.uniqueSlug,
						sku: op.sku,
						status: op.listingStatus,
						targetChannel: op.targetChannel,
						externalListingId: op.channelResult.externalListingId,
						externalUrl: op.channelResult.externalUrl,
						askingPrice: op.askingPrice,
						currency: op.currency,
						pricingJson: op.pricingJson,
						itemJson: op.itemJson,
						updatedAt: now
					})
					.where(eq(listings.id, op.storefrontListingId))
					.run();
			} else {
				tx.insert(listings)
					.values({
						id: op.storefrontListingId,
						inventoryItemId: op.inventoryItemId,
						slug: op.uniqueSlug,
						sku: op.sku,
						status: op.listingStatus,
						targetChannel: op.targetChannel,
						externalListingId: op.channelResult.externalListingId,
						externalUrl: op.channelResult.externalUrl,
						askingPrice: op.askingPrice,
						currency: op.currency,
						pricingJson: op.pricingJson,
						itemJson: op.itemJson,
						createdAt: now,
						updatedAt: now
					})
					.run();
			}
		}
	});

	invalidateCatalogCache();

	const results = validOps.map((op) => ({
		storefrontListingId: op.storefrontListingId,
		inventoryItemId: op.inventoryItemId,
		sku: op.sku,
		slug: op.uniqueSlug,
		status: op.listingStatus,
		showcaseUrl: `${baseUrl}/item/${op.uniqueSlug}`,
		channelResult: op.channelResult
	}));

	return json(
		{
			total: batchItems.length,
			successful: results.length,
			failed: errors.length,
			results,
			errors
		},
		{ status: 200 }
	);
};
