import { sqliteTable, text, integer, real } from 'drizzle-orm/sqlite-core';

export const storefrontConfig = sqliteTable('storefront_config', {
	id: integer('id').primaryKey(),
	storeName: text('store_name').notNull(),
	tagline: text('tagline').notNull(),
	logoImageHash: text('logo_image_hash'),
	heroBannerImageHash: text('hero_banner_image_hash'),
	themePreset: text('theme_preset').notNull().default('OMNIX_CLASSIC'),
	accentColorHex: text('accent_color_hex').notNull().default('#1976D2'),
	contactHeadline: text('contact_headline').notNull(),
	contactMarkdown: text('contact_markdown').notNull(),
	publicEmail: text('public_email').notNull(),
	locationSummary: text('location_summary').notNull(),
	enableGeneralInquiryForm: integer('enable_general_inquiry_form', { mode: 'boolean' })
		.notNull()
		.default(true),
	termsHeadline: text('terms_headline').notNull(),
	termsMarkdown: text('terms_markdown').notNull(),
	shippingReturnsMarkdown: text('shipping_returns_markdown').notNull(),
	requireTermsAck: integer('require_terms_ack', { mode: 'boolean' }).notNull().default(true),
	aboutHeadline: text('about_headline'),
	aboutMarkdown: text('about_markdown'),
	priceBandsJson: text('price_bands_json'),
	updatedAt: text('updated_at').notNull()
});

export const listings = sqliteTable('listings', {
	id: text('id').primaryKey(),
	inventoryItemId: text('inventory_item_id').notNull().unique(),
	slug: text('slug').unique(),
	sku: text('sku'),
	status: text('status').notNull().default('ACTIVE'), // ACTIVE | SOLD | ENDED
	targetChannel: text('target_channel').notNull().default('showcase'), // ebay | colnect | showcase
	externalListingId: text('external_listing_id'),
	externalUrl: text('external_url'),
	askingPrice: real('asking_price').notNull(),
	currency: text('currency').notNull().default('GBP'),
	pricingJson: text('pricing_json').notNull(),
	itemJson: text('item_json').notNull(),
	createdAt: text('created_at').notNull(),
	updatedAt: text('updated_at').notNull()
});

export const images = sqliteTable('images', {
	sha256Hash: text('sha256_hash').primaryKey(),
	mimeType: text('mime_type').notNull(),
	sizeBytes: integer('size_bytes').notNull(),
	storageKey: text('storage_key').notNull(),
	createdAt: text('created_at').notNull()
});

export const syncEvents = sqliteTable('sync_events', {
	eventId: text('event_id').primaryKey(),
	timestamp: text('timestamp').notNull(),
	type: text('type').notNull(), // ITEM_SOLD | INQUIRY_RECEIVED | LISTING_ERROR
	inventoryItemId: text('inventory_item_id'),
	channel: text('channel').notNull(),
	externalListingId: text('external_listing_id'),
	payloadJson: text('payload_json').notNull(),
	acknowledgedAt: text('acknowledged_at')
});

export const adapterCredentials = sqliteTable('adapter_credentials', {
	adapterId: text('adapter_id').primaryKey(),
	encryptedCredentialsJson: text('encrypted_credentials_json').notNull(),
	accessToken: text('access_token'),
	tokenExpiresAt: text('token_expires_at'),
	isConfigured: integer('is_configured', { mode: 'boolean' }).notNull().default(false),
	updatedAt: text('updated_at').notNull()
});

export type StorefrontConfigRow = typeof storefrontConfig.$inferSelect;
export type ListingRow = typeof listings.$inferSelect;
export type ImageRow = typeof images.$inferSelect;
export type SyncEventRow = typeof syncEvents.$inferSelect;
export type AdapterCredentialRow = typeof adapterCredentials.$inferSelect;
