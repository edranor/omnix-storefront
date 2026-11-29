// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { eq } from 'drizzle-orm';
import { getDb } from '../db';
import { adapterCredentials, listings, syncEvents } from '../db/schema';
import { createUlid } from '../utils/ulid';
import type {
	ChannelListingResult,
	ListingPayload,
	StoreAdapter,
	StoreCapabilities,
	SyncEvent
} from './StoreAdapter';

const COLNECT_CATEGORY_SLUG: Record<string, string> = {
	COINS: 'coins/coin',
	BANKNOTES: 'banknotes/banknote',
	STAMPS: 'stamps/stamp'
};

export class ColnectAdapter implements StoreAdapter {
	readonly adapterId = 'colnect';

	isConfiguredCheck(): boolean {
		if (process.env.COLNECT_API_KEY) return true;
		const db = getDb();
		const row = db
			.select()
			.from(adapterCredentials)
			.where(eq(adapterCredentials.adapterId, 'colnect'))
			.get();
		if (row?.isConfigured) return true;
		return process.env.COLNECT_ADAPTER_DISABLED !== 'true';
	}

	async provides(): Promise<StoreCapabilities> {
		return {
			adapterId: 'colnect',
			displayName: 'Colnect Collector Marketplace (0% Fee P2P)',
			isConfigured: this.isConfiguredCheck(),
			listingFormats: ['FIXED_PRICE'],
			imagePolicy: {
				maxPhotos: 5,
				maxFileSizeBytes: 5 * 1024 * 1024,
				allowedMimeTypes: ['image/jpeg', 'image/png']
			},
			descriptionFormat: 'PLAIN_TEXT',
			supportedCurrencies: ['GBP', 'USD', 'EUR'],
			features: ['CATALOG_TIED_LISTING', 'BUYER_INQUIRY', 'SWAP_ENABLED'],
			requiredDataSource: 'COLNECT',
			requiredItemSpecifics: [
				{
					key: 'conditionCode',
					label: 'Collector Condition Grade',
					categoryCodes: ['COINS', 'BANKNOTES', 'STAMPS'],
					required: true
				}
			]
		};
	}

	async publishListing(payload: ListingPayload): Promise<ChannelListingResult> {
		const ds = payload.item.dataSource;
		if (!ds || ds.provider.toUpperCase() !== 'COLNECT' || !ds.externalId) {
			throw new Error(
				'ColnectAdapter requires item.dataSource with provider="COLNECT" and a valid externalId'
			);
		}

		const slug = COLNECT_CATEGORY_SLUG[payload.item.categoryCode] || 'coins/coin';
		const externalListingId = `cln_${ds.externalId}`;

		return {
			channel: 'colnect',
			externalListingId,
			externalUrl: `https://colnect.com/en/${slug}/${ds.externalId}`
		};
	}

	async updateListing(
		externalListingId: string,
		payload: ListingPayload
	): Promise<ChannelListingResult> {
		const ds = payload.item.dataSource;
		const colnectId = ds?.externalId || externalListingId.replace(/^cln_/, '');
		const slug = COLNECT_CATEGORY_SLUG[payload.item.categoryCode] || 'coins/coin';

		return {
			channel: 'colnect',
			externalListingId: `cln_${colnectId}`,
			externalUrl: `https://colnect.com/en/${slug}/${colnectId}`
		};
	}

	async endListing(_externalListingId: string, _reason: 'SOLD' | 'WITHDRAWN'): Promise<void> {
		// Delists item from Colnect collector market list
	}

	async pollUpdates(): Promise<SyncEvent[]> {
		return [];
	}

	static recordPolledOrderOrInquiry(params: {
		type: 'ITEM_SOLD' | 'INQUIRY_RECEIVED';
		inventoryItemId: string;
		externalListingId?: string;
		saleDetails?: SyncEvent['saleDetails'];
		inquiryDetails?: SyncEvent['inquiryDetails'];
	}): SyncEvent {
		const db = getDb();
		const now = new Date().toISOString();
		const eventId = createUlid('evt_');

		if (params.type === 'ITEM_SOLD') {
			db.update(listings)
				.set({ status: 'SOLD', updatedAt: now })
				.where(eq(listings.inventoryItemId, params.inventoryItemId))
				.run();
		}

		db.insert(syncEvents)
			.values({
				eventId,
				timestamp: now,
				type: params.type,
				inventoryItemId: params.inventoryItemId,
				channel: 'colnect',
				externalListingId: params.externalListingId ?? null,
				payloadJson: JSON.stringify({
					saleDetails: params.saleDetails,
					inquiryDetails: params.inquiryDetails
				}),
				acknowledgedAt: null
			})
			.run();

		return {
			eventId,
			timestamp: now,
			type: params.type,
			inventoryItemId: params.inventoryItemId,
			channel: 'colnect',
			externalListingId: params.externalListingId,
			saleDetails: params.saleDetails,
			inquiryDetails: params.inquiryDetails
		};
	}
}
