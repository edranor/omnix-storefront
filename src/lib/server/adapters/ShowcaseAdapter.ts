// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { eq, or } from 'drizzle-orm';
import { getDb } from '../db';
import { listings, syncEvents } from '../db/schema';
import { createUlid } from '../utils/ulid';
import { slugify, deriveListingSlug } from '../../utils/slug';
import { getPublicStorefrontUrl } from '../url';
import type {
	ChannelListingResult,
	InquiryDetails,
	ListingPayload,
	StoreAdapter,
	StoreCapabilities,
	SyncEvent
} from './StoreAdapter';

export class ShowcaseAdapter implements StoreAdapter {
	readonly adapterId = 'showcase';

	async provides(): Promise<StoreCapabilities> {
		return {
			adapterId: 'showcase',
			displayName: 'Omnix Direct Showcase Inquiry',
			isConfigured: true,
			listingFormats: ['FIXED_PRICE', 'BEST_OFFER'],
			imagePolicy: {
				maxPhotos: 99,
				maxFileSizeBytes: 15 * 1024 * 1024,
				allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp']
			},
			descriptionFormat: 'MARKDOWN',
			supportedCurrencies: ['GBP', 'USD', 'EUR', 'CAD', 'AUD', 'CHF'],
			features: ['BUYER_INQUIRY', 'OFFERS_ENABLED', 'SWAP_ENABLED'],
			requiredItemSpecifics: [
				{
					key: 'countryCode',
					label: 'Country Code',
					categoryCodes: ['COINS', 'BANKNOTES', 'STAMPS'],
					required: true
				}
			]
		};
	}

	async publishListing(payload: ListingPayload): Promise<ChannelListingResult> {
		const listingId = payload.storefrontListingId || `lst_${payload.inventoryItemId.slice(0, 10)}`;
		const baseUrl = getPublicStorefrontUrl();
		const slug = payload.slug || deriveListingSlug(payload.item) || slugify(payload.item.title);
		return {
			channel: 'showcase',
			externalListingId: listingId,
			externalUrl: `${baseUrl}/item/${slug || listingId}`
		};
	}

	async updateListing(
		externalListingId: string,
		payload: ListingPayload
	): Promise<ChannelListingResult> {
		const listingId = payload.storefrontListingId || externalListingId;
		const baseUrl = getPublicStorefrontUrl();
		const slug = payload.slug || deriveListingSlug(payload.item) || slugify(payload.item.title);
		return {
			channel: 'showcase',
			externalListingId: listingId,
			externalUrl: `${baseUrl}/item/${slug || listingId}`
		};
	}

	async endListing(_externalListingId: string, _reason: 'SOLD' | 'WITHDRAWN'): Promise<void> {
		// Showcase status is managed directly in the Storefront listings table
	}

	static createInquiryEvent(params: {
		inventoryItemId: string | null;
		senderName: string;
		senderEmail: string;
		message: string;
		termsAccepted?: boolean;
		inquiryType?: 'PURCHASE' | 'QUESTION' | string;
		shippingZone?: string;
		agreedPrice?: number;
		postageAmount?: number;
		taxAmount?: number;
		taxLabel?: string;
		paymentMethod?: string;
		postalAddress?: string;
		holdDurationDays?: number;
		bundleItems?: import('./StoreAdapter').BundleItemSummary[];
	}): SyncEvent {
		const db = getDb();
		const eventId = createUlid('evt_');
		const timestamp = new Date().toISOString();
		const isPurchase = (params.inquiryType || '').toUpperCase() === 'PURCHASE';

		let resolvedInventoryItemId = params.inventoryItemId;
		let resolvedAgreedPrice = params.agreedPrice;
		let resolvedBundleItems: import('./StoreAdapter').BundleItemSummary[] | undefined =
			params.bundleItems && params.bundleItems.length > 0 ? [...params.bundleItems] : undefined;

		if (isPurchase) {
			if (resolvedBundleItems && resolvedBundleItems.length > 0) {
				let calculatedSum = 0;
				const normalizedBundle: import('./StoreAdapter').BundleItemSummary[] = [];
				for (const bItem of resolvedBundleItems) {
					const existingListing = db
						.select()
						.from(listings)
						.where(
							or(
								eq(listings.inventoryItemId, bItem.inventoryItemId),
								eq(listings.id, bItem.inventoryItemId)
							)
						)
						.get();

					if (existingListing) {
						let itemTitle = bItem.title;
						if (!itemTitle) {
							try {
								itemTitle = JSON.parse(existingListing.itemJson)?.title;
							} catch {}
						}
						const price = existingListing.askingPrice;
						calculatedSum += price;
						normalizedBundle.push({
							inventoryItemId: existingListing.inventoryItemId,
							storefrontListingId: existingListing.id,
							sku: existingListing.sku || bItem.sku || undefined,
							title: itemTitle || existingListing.id,
							askingPrice: price
						});
						db.update(listings)
							.set({
								status: 'RESERVED',
								updatedAt: timestamp
							})
							.where(eq(listings.id, existingListing.id))
							.run();
					} else {
						const price = 0;
						calculatedSum += price;
						normalizedBundle.push({
							...bItem,
							askingPrice: price
						});
					}
				}
				resolvedBundleItems = normalizedBundle;
				if (!resolvedInventoryItemId && normalizedBundle.length > 0) {
					resolvedInventoryItemId = normalizedBundle[0].inventoryItemId;
				}
				resolvedAgreedPrice = Number(calculatedSum.toFixed(2));
			} else if (params.inventoryItemId) {
				const existingListing = db
					.select()
					.from(listings)
					.where(
						or(
							eq(listings.inventoryItemId, params.inventoryItemId),
							eq(listings.id, params.inventoryItemId)
						)
					)
					.get();

				if (existingListing) {
					resolvedInventoryItemId = existingListing.inventoryItemId;
					resolvedAgreedPrice = existingListing.askingPrice;
					db.update(listings)
						.set({
							status: 'RESERVED',
							updatedAt: timestamp
						})
						.where(eq(listings.id, existingListing.id))
						.run();
				}
			}
		}

		const inquiryDetails: InquiryDetails = {
			senderName: params.senderName.trim(),
			senderEmail: params.senderEmail.trim(),
			message: params.message.trim(),
			...(params.inquiryType ? { inquiryType: params.inquiryType } : {}),
			...(params.shippingZone ? { shippingZone: params.shippingZone } : {}),
			...(resolvedAgreedPrice !== undefined ? { agreedPrice: resolvedAgreedPrice } : {}),
			...(params.postageAmount !== undefined ? { postageAmount: params.postageAmount } : {}),
			...(params.taxAmount !== undefined ? { taxAmount: params.taxAmount } : {}),
			...(params.taxLabel ? { taxLabel: params.taxLabel } : {}),
			...(params.paymentMethod ? { paymentMethod: params.paymentMethod } : {}),
			...(params.postalAddress ? { postalAddress: params.postalAddress.trim() } : {}),
			...(params.holdDurationDays !== undefined ? { holdDurationDays: params.holdDurationDays } : {}),
			...(resolvedBundleItems && resolvedBundleItems.length > 0
				? { bundleItems: resolvedBundleItems }
				: {})
		};

		const eventType: SyncEvent['type'] = isPurchase ? 'ITEM_RESERVED' : 'INQUIRY_RECEIVED';

		db.insert(syncEvents)
			.values({
				eventId,
				timestamp,
				type: eventType,
				inventoryItemId: resolvedInventoryItemId,
				channel: 'showcase',
				externalListingId: null,
				payloadJson: JSON.stringify({ inquiryDetails }),
				acknowledgedAt: null
			})
			.run();

		return {
			eventId,
			timestamp,
			type: eventType,
			inventoryItemId: resolvedInventoryItemId,
			channel: 'showcase',
			inquiryDetails
		};
	}
}
