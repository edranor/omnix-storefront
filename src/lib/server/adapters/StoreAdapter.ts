// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

export interface AttributeRequirement {
	key: string;
	label: string;
	categoryCodes: string[]; // e.g. ["COINS", "BANKNOTES"]
	required: boolean;
}

export interface StoreCapabilities {
	adapterId: string; // e.g. "ebay", "colnect", "showcase"
	displayName: string; // e.g. "eBay UK / US"
	isConfigured: boolean; // Whether seller credentials/tokens are valid
	listingFormats: ('FIXED_PRICE' | 'BEST_OFFER' | 'AUCTION')[];
	imagePolicy: {
		maxPhotos: number; // e.g. 24 for eBay, 5 for Colnect, 99 for Showcase
		maxFileSizeBytes: number;
		allowedMimeTypes: string[];
	};
	descriptionFormat: 'PLAIN_TEXT' | 'HTML' | 'MARKDOWN';
	supportedCurrencies: string[]; // ["GBP", "USD", "EUR"]
	features: (
		| 'AUTO_DELIST_ON_SOLD'
		| 'OFFERS_ENABLED'
		| 'BUYER_INQUIRY'
		| 'CATALOG_TIED_LISTING'
		| 'SWAP_ENABLED'
	)[];
	requiredDataSource?: string; // e.g. "COLNECT" if channel requires a specific catalog ID
	requiredItemSpecifics: AttributeRequirement[];
}

export interface ListingPricing {
	askingPrice: number;
	currency: string;
	listingFormat?: 'FIXED_PRICE' | 'BEST_OFFER' | 'AUCTION';
	bestOffer?: {
		enabled: boolean;
		autoAcceptPrice?: number;
		minimumOfferPrice?: number;
	};
}

export interface ListingItemCertification {
	service: string;
	certNumber: string;
	grade: string;
	verificationUrl?: string;
}

export interface CatalogReference {
	publisher: string;
	code: string;
}

export interface ListingImageRef {
	hash: string;
	role: 'PRIMARY_OBVERSE' | 'REVERSE' | 'SLAB' | 'DETAIL' | string;
	caption?: string;
}

export interface ListingItemDetails {
	title: string;
	categoryCode: 'COINS' | 'BANKNOTES' | 'STAMPS' | string;
	countryCode: string;
	countryName: string;
	section?: string;
	set?: string;
	theme?: string;
	issueYear?: number;
	faceValue?: string;
	faceValueInscription?: string;
	additionalText?: string;
	conditionCode?: string;
	conditionName?: string;
	certification?: ListingItemCertification;
	catalogReferences?: CatalogReference[];
	dataSource?: {
		provider: string;
		externalId: string;
	};
	attributes?: Record<string, string | number | boolean | null | undefined>;
	sellerNotes?: string;
	imageHashes?: ListingImageRef[];
	sku?: string;
}

export interface ListingPayload {
	inventoryItemId: string;
	targetChannel: 'ebay' | 'colnect' | 'showcase' | string;
	pricing: ListingPricing;
	item: ListingItemDetails;
	storefrontListingId?: string;
	slug?: string;
	status?: 'ACTIVE' | 'SOLD' | 'ENDED' | string;
	sku?: string;
}

export interface ChannelListingResult {
	channel: string;
	externalListingId: string;
	externalUrl: string;
}

export interface SaleDetails {
	soldPrice: number;
	currency: string;
	buyerHandle?: string;
	externalOrderId?: string;
	notes?: string;
}

export interface BundleItemSummary {
	inventoryItemId: string;
	storefrontListingId?: string;
	sku?: string;
	title?: string;
	askingPrice?: number;
}

export interface InquiryDetails {
	senderName: string;
	senderEmail: string;
	message: string;
	termsAccepted?: boolean;
	inquiryType?: 'PURCHASE' | 'QUESTION' | string;
	shippingZone?: string;
	agreedPrice?: number;
	postageAmount?: number;
	paymentMethod?: string;
	postalAddress?: string;
	holdDurationDays?: number;
	bundleItems?: BundleItemSummary[];
}

export interface ListingErrorDetails {
	code: string;
	message: string;
}

export interface SyncEvent {
	eventId: string;
	timestamp: string;
	type: 'ITEM_SOLD' | 'ITEM_RESERVED' | 'INQUIRY_RECEIVED' | 'LISTING_ERROR';
	inventoryItemId: string | null;
	channel: string;
	externalListingId?: string;
	saleDetails?: SaleDetails;
	inquiryDetails?: InquiryDetails;
	errorDetails?: ListingErrorDetails;
}

export interface StoreAdapter {
	readonly adapterId: string;
	provides(): Promise<StoreCapabilities>;
	publishListing(payload: ListingPayload): Promise<ChannelListingResult>;
	updateListing(externalListingId: string, payload: ListingPayload): Promise<ChannelListingResult>;
	endListing(externalListingId: string, reason: 'SOLD' | 'WITHDRAWN'): Promise<void>;
	handleWebhook?(request: Request): Promise<SyncEvent[]>;
	pollUpdates?(): Promise<SyncEvent[]>;
}
