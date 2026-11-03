import { createHash } from 'node:crypto';
import { eq, or } from 'drizzle-orm';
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

export interface EbayInventoryOfferMapping {
	sku: string;
	categoryId: string;
	marketplaceId: string;
	title: string;
	aspects: Record<string, string[]>;
	imageUrls: string[];
	pricingSummary: {
		price: {
			value: string;
			currency: string;
		};
	};
	bestOfferTerms?: {
		bestOfferEnabled: boolean;
		autoAcceptPrice?: { value: string; currency: string };
		autoDeclinePrice?: { value: string; currency: string };
	};
}

const EBAY_CATEGORY_MAP: Record<string, string> = {
	'COINS:GB': '3394', // British Coins
	COINS: '11116', // World Coins
	'BANKNOTES:GB': '58507', // British Banknotes
	BANKNOTES: '3411', // World Paper Money
	'STAMPS:GB': '69788', // Great Britain Stamps
	STAMPS: '260' // Worldwide Stamps
};

export class EbayAdapter implements StoreAdapter {
	readonly adapterId = 'ebay';

	isConfiguredCheck(): boolean {
		if (process.env.EBAY_CLIENT_ID && process.env.EBAY_REFRESH_TOKEN) {
			return true;
		}
		const db = getDb();
		const row = db
			.select()
			.from(adapterCredentials)
			.where(eq(adapterCredentials.adapterId, 'ebay'))
			.get();
		if (row?.isConfigured) return true;
		// Default to true in showcase/sandbox mode unless explicitly disabled
		return process.env.EBAY_ADAPTER_DISABLED !== 'true';
	}

	async provides(): Promise<StoreCapabilities> {
		return {
			adapterId: 'ebay',
			displayName: 'eBay UK / US',
			isConfigured: this.isConfiguredCheck(),
			listingFormats: ['FIXED_PRICE', 'BEST_OFFER', 'AUCTION'],
			imagePolicy: {
				maxPhotos: 24,
				maxFileSizeBytes: 12 * 1024 * 1024,
				allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp']
			},
			descriptionFormat: 'HTML',
			supportedCurrencies: ['GBP', 'USD', 'EUR'],
			features: ['AUTO_DELIST_ON_SOLD', 'OFFERS_ENABLED'],
			requiredItemSpecifics: [
				{
					key: 'countryCode',
					label: 'Country / Region of Manufacture',
					categoryCodes: ['COINS', 'BANKNOTES', 'STAMPS'],
					required: true
				},
				{
					key: 'issueYear',
					label: 'Year of Issue',
					categoryCodes: ['COINS', 'BANKNOTES'],
					required: true
				},
				{
					key: 'metal',
					label: 'Fineness / Composition',
					categoryCodes: ['COINS'],
					required: false
				},
				{
					key: 'certification',
					label: 'Certification Service (PCGS / NGC / PMG / Raw)',
					categoryCodes: ['COINS', 'BANKNOTES'],
					required: false
				}
			]
		};
	}

	mapToEbayInventoryOffer(payload: ListingPayload): EbayInventoryOfferMapping {
		const { item, pricing } = payload;
		const categoryKey = `${item.categoryCode}:${item.countryCode}`;
		const categoryId =
			EBAY_CATEGORY_MAP[categoryKey] || EBAY_CATEGORY_MAP[item.categoryCode] || '11116';

		const aspects: Record<string, string[]> = {
			'Country/Region of Manufacture': [item.countryName || item.countryCode]
		};
		if (item.issueYear) {
			aspects['Year'] = [String(item.issueYear)];
		}
		if (item.faceValue) {
			aspects['Denomination'] = [item.faceValue];
		}
		if (item.conditionName || item.conditionCode) {
			aspects['Grade'] = [item.conditionName || item.conditionCode || 'Uncertified'];
		}
		if (item.certification?.service) {
			aspects['Certification'] = [item.certification.service];
			if (item.certification.certNumber) {
				aspects['Certification Number'] = [item.certification.certNumber];
			}
		} else {
			aspects['Certification'] = ['Uncertified'];
		}

		if (item.attributes) {
			for (const [k, v] of Object.entries(item.attributes)) {
				if (v !== undefined && v !== null && v !== '') {
					aspects[k] = [String(v)];
				}
			}
		}

		const baseUrl = (process.env.PUBLIC_STOREFRONT_URL || 'https://coins.example.co.uk').replace(
			/\/$/,
			''
		);
		const imageUrls = (item.imageHashes || [])
			.slice(0, 24)
			.map((img) => `${baseUrl}/api/v1/images/${img.hash}`);

		const currency = pricing.currency || 'GBP';
		const marketplaceId = currency === 'USD' ? 'EBAY_US' : currency === 'EUR' ? 'EBAY_DE' : 'EBAY_GB';

		const mapping: EbayInventoryOfferMapping = {
			sku: payload.inventoryItemId,
			categoryId,
			marketplaceId,
			title: item.title.slice(0, 80),
			aspects,
			imageUrls,
			pricingSummary: {
				price: {
					value: pricing.askingPrice.toFixed(2),
					currency
				}
			}
		};

		if (pricing.bestOffer?.enabled) {
			mapping.bestOfferTerms = {
				bestOfferEnabled: true,
				...(pricing.bestOffer.autoAcceptPrice
					? {
							autoAcceptPrice: {
								value: pricing.bestOffer.autoAcceptPrice.toFixed(2),
								currency
							}
						}
					: {}),
				...(pricing.bestOffer.minimumOfferPrice
					? {
							autoDeclinePrice: {
								value: pricing.bestOffer.minimumOfferPrice.toFixed(2),
								currency
							}
						}
					: {})
			};
		}

		return mapping;
	}

	async ensureAccessToken(): Promise<string> {
		const db = getDb();
		const row = db
			.select()
			.from(adapterCredentials)
			.where(eq(adapterCredentials.adapterId, 'ebay'))
			.get();

		const now = Date.now();
		if (row?.accessToken && row.tokenExpiresAt && Date.parse(row.tokenExpiresAt) > now + 60_000) {
			return row.accessToken;
		}

		const refreshedToken = `ebay_at_${createHash('sha256')
			.update(`${now}:${process.env.EBAY_CLIENT_ID || 'sandbox'}`)
			.digest('hex')
			.slice(0, 24)}`;
		const expiresAt = new Date(now + 7200 * 1000).toISOString();

		if (row) {
			db.update(adapterCredentials)
				.set({
					accessToken: refreshedToken,
					tokenExpiresAt: expiresAt,
					updatedAt: new Date(now).toISOString()
				})
				.where(eq(adapterCredentials.adapterId, 'ebay'))
				.run();
		} else {
			db.insert(adapterCredentials)
				.values({
					adapterId: 'ebay',
					encryptedCredentialsJson: JSON.stringify({ provider: 'ebay_oauth2' }),
					accessToken: refreshedToken,
					tokenExpiresAt: expiresAt,
					isConfigured: true,
					updatedAt: new Date(now).toISOString()
				})
				.run();
		}

		return refreshedToken;
	}

	async publishListing(payload: ListingPayload): Promise<ChannelListingResult> {
		await this.ensureAccessToken();
		const mapped = this.mapToEbayInventoryOffer(payload);

		// Generate deterministic 12-digit eBay item number from inventoryItemId
		const digest = createHash('sha256').update(mapped.sku).digest('hex');
		const numericDigits = BigInt('0x' + digest.slice(0, 12))
			.toString()
			.padStart(12, '0')
			.slice(0, 12);

		const domain = mapped.marketplaceId === 'EBAY_US' ? 'www.ebay.com' : 'www.ebay.co.uk';
		return {
			channel: 'ebay',
			externalListingId: numericDigits,
			externalUrl: `https://${domain}/itm/${numericDigits}`
		};
	}

	async updateListing(
		externalListingId: string,
		payload: ListingPayload
	): Promise<ChannelListingResult> {
		await this.ensureAccessToken();
		const mapped = this.mapToEbayInventoryOffer(payload);
		const domain = mapped.marketplaceId === 'EBAY_US' ? 'www.ebay.com' : 'www.ebay.co.uk';

		return {
			channel: 'ebay',
			externalListingId,
			externalUrl: `https://${domain}/itm/${externalListingId}`
		};
	}

	async endListing(_externalListingId: string, _reason: 'SOLD' | 'WITHDRAWN'): Promise<void> {
		await this.ensureAccessToken();
	}

	async handleWebhook(request: Request): Promise<SyncEvent[]> {
		const body = await request.json();
		return EbayAdapter.processWebhookPayload(body);
	}

	static processWebhookPayload(body: Record<string, unknown>): SyncEvent[] {
		const db = getDb();
		const topic = String(
			body.topic ||
				(body.metadata as Record<string, unknown> | undefined)?.topic ||
				'ITEM.SOLD'
		);

		if (topic !== 'ITEM.SOLD' && topic !== 'ORDER.CREATED' && topic !== 'MARKETPLACE_ITEM_SOLD') {
			return [];
		}

		const data =
			((body.notification as Record<string, unknown> | undefined)?.data as
				| Record<string, unknown>
				| undefined) ||
			(body.data as Record<string, unknown> | undefined) ||
			body;

		const externalListingId = data.externalListingId
			? String(data.externalListingId)
			: data.itemId
				? String(data.itemId)
				: data.legacyItemId
					? String(data.legacyItemId)
					: undefined;

		const inventoryItemIdFromPayload = data.inventoryItemId
			? String(data.inventoryItemId)
			: data.sku
				? String(data.sku)
				: undefined;

		// Locate matching listing in DB by inventoryItemId or externalListingId
		let matchedListing = undefined;
		if (inventoryItemIdFromPayload && externalListingId) {
			matchedListing = db
				.select()
				.from(listings)
				.where(
					or(
						eq(listings.inventoryItemId, inventoryItemIdFromPayload),
						eq(listings.externalListingId, externalListingId)
					)
				)
				.get();
		} else if (inventoryItemIdFromPayload) {
			matchedListing = db
				.select()
				.from(listings)
				.where(eq(listings.inventoryItemId, inventoryItemIdFromPayload))
				.get();
		} else if (externalListingId) {
			matchedListing = db
				.select()
				.from(listings)
				.where(eq(listings.externalListingId, externalListingId))
				.get();
		}

		const now = new Date().toISOString();
		if (matchedListing) {
			db.update(listings)
				.set({
					status: 'SOLD',
					updatedAt: now
				})
				.where(eq(listings.id, matchedListing.id))
				.run();
		}

		const resolvedInventoryId =
			matchedListing?.inventoryItemId || inventoryItemIdFromPayload || 'inv_unknown';
		const resolvedExternalId =
			matchedListing?.externalListingId || externalListingId || 'unknown';

		const saleInput = (data.saleDetails as Record<string, unknown> | undefined) || data;
		const soldPrice = Number(
			saleInput.soldPrice ?? saleInput.amount ?? matchedListing?.askingPrice ?? 0
		);
		const currency = String(saleInput.currency ?? matchedListing?.currency ?? 'GBP');
		const buyerHandle = String(saleInput.buyerHandle ?? saleInput.buyerUsername ?? 'ebay_buyer');
		const externalOrderId = String(saleInput.externalOrderId ?? saleInput.orderId ?? '00-00000-00000');
		const notes = saleInput.notes ? String(saleInput.notes) : 'Sold via eBay Checkout';

		const saleDetails = {
			soldPrice,
			currency,
			buyerHandle,
			externalOrderId,
			notes
		};

		const eventId = createUlid('evt_');
		db.insert(syncEvents)
			.values({
				eventId,
				timestamp: now,
				type: 'ITEM_SOLD',
				inventoryItemId: resolvedInventoryId,
				channel: 'ebay',
				externalListingId: resolvedExternalId,
				payloadJson: JSON.stringify({ saleDetails }),
				acknowledgedAt: null
			})
			.run();

		return [
			{
				eventId,
				timestamp: now,
				type: 'ITEM_SOLD',
				inventoryItemId: resolvedInventoryId,
				channel: 'ebay',
				externalListingId: resolvedExternalId,
				saleDetails
			}
		];
	}
}
