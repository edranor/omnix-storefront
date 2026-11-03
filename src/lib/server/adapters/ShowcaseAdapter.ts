import { getDb } from '../db';
import { syncEvents } from '../db/schema';
import { createUlid } from '../utils/ulid';
import { slugify, deriveListingSlug } from '../../utils/slug';
import type {
	ChannelListingResult,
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
				maxFileSizeBytes: 25 * 1024 * 1024,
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
		const baseUrl = (process.env.PUBLIC_STOREFRONT_URL || 'https://coins.example.co.uk').replace(
			/\/$/,
			''
		);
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
		const baseUrl = (process.env.PUBLIC_STOREFRONT_URL || 'https://coins.example.co.uk').replace(
			/\/$/,
			''
		);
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
	}): SyncEvent {
		const db = getDb();
		const eventId = createUlid('evt_');
		const timestamp = new Date().toISOString();
		const inquiryDetails = {
			senderName: params.senderName.trim(),
			senderEmail: params.senderEmail.trim(),
			message: params.message.trim()
		};

		db.insert(syncEvents)
			.values({
				eventId,
				timestamp,
				type: 'INQUIRY_RECEIVED',
				inventoryItemId: params.inventoryItemId,
				channel: 'showcase',
				externalListingId: null,
				payloadJson: JSON.stringify({ inquiryDetails }),
				acknowledgedAt: null
			})
			.run();

		return {
			eventId,
			timestamp,
			type: 'INQUIRY_RECEIVED',
			inventoryItemId: params.inventoryItemId,
			channel: 'showcase',
			inquiryDetails
		};
	}
}
