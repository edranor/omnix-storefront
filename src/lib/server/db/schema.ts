// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { sqliteTable, text, integer, real } from 'drizzle-orm/sqlite-core';

export const storefrontConfig = sqliteTable('storefront_config', {
	id: integer('id').primaryKey(),
	storeName: text('store_name').notNull(),
	tagline: text('tagline').notNull(),
	publicUrl: text('public_url'),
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
	shippingRatesJson: text('shipping_rates_json'),
	paymentMethodsJson: text('payment_methods_json'),
	smtpConfigJson: text('smtp_config_json'),
	emailTemplatesJson: text('email_templates_json'),
	announcementJson: text('announcement_json'),
	storefrontApiKeyEncrypted: text('storefront_api_key_encrypted'),
	storefrontApiKeyRotatedAt: text('storefront_api_key_rotated_at'),
	storefrontApiKeyPreviousEncrypted: text('storefront_api_key_previous_encrypted'),
	storefrontApiKeyGraceUntil: text('storefront_api_key_grace_until'),
	pulseApiKeyEncrypted: text('pulse_api_key_encrypted'),
	backofficeSyncJson: text('backoffice_sync_json'),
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

export const customers = sqliteTable('customers', {
	id: text('id').primaryKey(),
	email: text('email').notNull().unique(),
	passwordHash: text('password_hash').notNull(),
	name: text('name').notNull(),
	phone: text('phone'),
	emailVerified: integer('email_verified', { mode: 'boolean' }).notNull().default(false),
	status: text('status').notNull().default('ACTIVE'), // ACTIVE | BLOCKED
	invoiceRequested: integer('invoice_requested', { mode: 'boolean' }).notNull().default(false),
	invoiceRequestedAt: text('invoice_requested_at'),
	invoiceApproved: integer('invoice_approved', { mode: 'boolean' }).notNull().default(false),
	abandonedLocksCount: integer('abandoned_locks_count').notNull().default(0),
	lastAbandonedLockAt: text('last_abandoned_lock_at'),
	notes: text('notes'),
	createdAt: text('created_at').notNull(),
	updatedAt: text('updated_at').notNull()
});

export const customerAddresses = sqliteTable('customer_addresses', {
	id: text('id').primaryKey(),
	customerId: text('customer_id').notNull(),
	label: text('label').notNull().default('Home'),
	recipientName: text('recipient_name').notNull(),
	line1: text('line1').notNull(),
	line2: text('line2'),
	city: text('city').notNull(),
	county: text('county'),
	postcode: text('postcode').notNull(),
	countryCode: text('country_code').notNull().default('GB'),
	countryName: text('country_name').notNull().default('United Kingdom'),
	isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
	createdAt: text('created_at').notNull(),
	updatedAt: text('updated_at').notNull()
});

export const customerSessions = sqliteTable('customer_sessions', {
	id: text('id').primaryKey(),
	customerId: text('customer_id').notNull(),
	tokenHash: text('token_hash').notNull().unique(),
	expiresAt: text('expires_at').notNull(),
	createdAt: text('created_at').notNull()
});

export const emailVerificationCodes = sqliteTable('email_verification_codes', {
	id: text('id').primaryKey(),
	customerId: text('customer_id').notNull(),
	email: text('email').notNull(),
	purpose: text('purpose').notNull().default('VERIFY_EMAIL'), // VERIFY_EMAIL | RESET_PASSWORD
	codeHash: text('code_hash').notNull(),
	attempts: integer('attempts').notNull().default(0),
	expiresAt: text('expires_at').notNull(),
	usedAt: text('used_at'),
	createdAt: text('created_at').notNull()
});

export const orders = sqliteTable('orders', {
	id: text('id').primaryKey(),
	orderNumber: text('order_number').notNull().unique(),
	customerId: text('customer_id').notNull(),
	customerEmail: text('customer_email').notNull(),
	customerName: text('customer_name').notNull(),
	status: text('status').notNull().default('AWAITING_PAYMENT'), // CHECKOUT_LOCK | AWAITING_PAYMENT | PAID | DISPATCHED | CANCELLED
	paymentMethod: text('payment_method').notNull(), // STRIPE | PAYPAL | INVOICE
	paymentReference: text('payment_reference'),
	subtotalAmount: real('subtotal_amount').notNull(),
	shippingOptionId: text('shipping_option_id').notNull(),
	shippingLabel: text('shipping_label').notNull(),
	shippingAmount: real('shipping_amount').notNull(),
	taxAmount: real('tax_amount').notNull().default(0.0),
	taxLabel: text('tax_label'),
	totalAmount: real('total_amount').notNull(),
	currency: text('currency').notNull().default('GBP'),
	shippingAddressJson: text('shipping_address_json').notNull(),
	customerNote: text('customer_note'),
	invoiceSentAt: text('invoice_sent_at'),
	paidAt: text('paid_at'),
	dispatchedAt: text('dispatched_at'),
	trackingNumber: text('tracking_number'),
	trackingCarrier: text('tracking_carrier'),
	expiresAt: text('expires_at'),
	createdAt: text('created_at').notNull(),
	updatedAt: text('updated_at').notNull()
});

export const orderItems = sqliteTable('order_items', {
	id: text('id').primaryKey(),
	orderId: text('order_id').notNull(),
	inventoryItemId: text('inventory_item_id').notNull(),
	listingId: text('listing_id'),
	sku: text('sku'),
	title: text('title').notNull(),
	price: real('price').notNull(),
	currency: text('currency').notNull().default('GBP'),
	primaryImageHash: text('primary_image_hash')
});

export const pluginConfig = sqliteTable('plugin_config', {
	pluginId: text('plugin_id').primaryKey(),
	pluginType: text('plugin_type').notNull(), // SHIPPING | TAX
	name: text('name').notNull(),
	description: text('description'),
	isEnabled: integer('is_enabled', { mode: 'boolean' }).notNull().default(true),
	isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
	configJson: text('config_json').notNull(),
	updatedAt: text('updated_at').notNull()
});

export type StorefrontConfigRow = typeof storefrontConfig.$inferSelect;
export type ListingRow = typeof listings.$inferSelect;
export type ImageRow = typeof images.$inferSelect;
export type SyncEventRow = typeof syncEvents.$inferSelect;
export type AdapterCredentialRow = typeof adapterCredentials.$inferSelect;
export type CustomerRow = typeof customers.$inferSelect;
export type CustomerAddressRow = typeof customerAddresses.$inferSelect;
export type CustomerSessionRow = typeof customerSessions.$inferSelect;
export type EmailVerificationCodeRow = typeof emailVerificationCodes.$inferSelect;
export type OrderRow = typeof orders.$inferSelect;
export type OrderItemRow = typeof orderItems.$inferSelect;
export type PluginConfigRow = typeof pluginConfig.$inferSelect;
