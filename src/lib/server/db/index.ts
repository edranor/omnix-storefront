import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { eq, isNull } from 'drizzle-orm';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import * as schema from './schema';
import { slugify } from '../../utils/slug';
import { decryptPayload, encryptPayload, isEncrypted } from '../security/encryption';
import type { PriceBandConfig } from '../../utils/priceBands';
export type { PriceBandConfig } from '../../utils/priceBands';
import {
	DEFAULT_SHIPPING_RATES,
	DEFAULT_SHIPPING_RATE_OPTIONS,
	type ShippingRateConfig,
	type ShippingRateOption
} from '../plugins/types';
import { pluginRegistry } from '../plugins/PluginRegistry';
export {
	DEFAULT_SHIPPING_RATES,
	DEFAULT_SHIPPING_RATE_OPTIONS,
	type ShippingRateConfig,
	type ShippingRateOption
};

export interface PaymentMethodConfig {
	enableStripe: boolean;
	enablePaypal: boolean;
	enableInvoice: boolean;
	paypalEnvironment?: 'sandbox' | 'production';
	paypalClientId?: string;
	paypalClientSecret?: string;
	stripePublishableKey?: string;
	stripeSecretKey?: string;
	// Invoicing & Bank Remittance
	invoicePrefix?: string;
	invoiceDueDays?: number;
	invoiceVatNumber?: string;
	bankName?: string;
	bankAccountName?: string;
	bankSortCode?: string;
	bankAccountNumber?: string;
	bankIban?: string;
	invoiceFooterNote?: string;
}

export const DEFAULT_PAYMENT_METHODS: PaymentMethodConfig = {
	enableStripe: false,
	enablePaypal: true,
	enableInvoice: true,
	invoicePrefix: 'INV-',
	invoiceDueDays: 7,
	bankName: 'Barclays Bank UK',
	bankAccountName: 'Coins on a Budget',
	bankSortCode: '20-00-00',
	bankAccountNumber: '12345678',
	invoiceFooterNote:
		'Payment is due within 7 days of invoice date. Please quote your Order Reference on payment transfer.'
};

export interface SmtpServerConfig {
	host?: string;
	port?: number;
	secure?: boolean;
	user?: string;
	pass?: string;
	from?: string;
}

export interface EmailTemplatesConfig {
	dispatchedSubject?: string;
	dispatchedBody?: string;
	invoiceSubject?: string;
	invoiceBody?: string;
	paymentSubject?: string;
	paymentBody?: string;
	enquiryReplySubject?: string;
	enquiryReplyBody?: string;
}

export interface StorefrontConfigPayload {
	branding: {
		storeName: string;
		tagline: string;
		publicUrl?: string | null;
		logoImageHash: string | null;
		heroBannerImageHash: string | null;
		themePreset:
			| 'OMNIX_CLASSIC'
			| 'DARK_VELVET'
			| 'ROYAL_GOLD'
			| 'SLATE_MODERN'
			| 'HERITAGE_GOLD'
			| 'ROYAL_NAVY'
			| 'PHILATELIC_CRIMSON'
			| 'MODERN_SLATE';
		accentColorHex: string;
	};
	contactPage: {
		headline: string;
		bodyMarkdown: string;
		publicEmail: string;
		locationSummary: string;
		enableGeneralInquiryForm: boolean;
	};
	termsPage: {
		headline: string;
		termsMarkdown: string;
		shippingAndReturnsMarkdown: string;
		requireTermsAcknowledgementOnInquiry: boolean;
	};
	aboutPage: {
		headline: string;
		bodyMarkdown: string;
	};
	priceBands?: PriceBandConfig[];
	shippingRates: ShippingRateConfig;
	paymentMethods?: PaymentMethodConfig;
	smtpConfig?: SmtpServerConfig;
	emailTemplates?: EmailTemplatesConfig;
}

export const DEFAULT_STOREFRONT_CONFIG: StorefrontConfigPayload = {
	branding: {
		storeName: 'Omnix Storefront',
		tagline: 'Numismatics & Collectables Showcase',
		publicUrl: null,
		logoImageHash: null,
		heroBannerImageHash: null,
		themePreset: 'OMNIX_CLASSIC',
		accentColorHex: '#1976D2'
	},
	aboutPage: {
		headline: 'About Omnix Storefront',
		bodyMarkdown:
			'Welcome to **Omnix Storefront**—an online numismatics and collectibles showcase.\n\nBrowse our comprehensive catalog of coins, banknotes, and historical items. You can filter by country, reign, denomination, and price tier, or reach out directly using our contact form.\n\n### Ordering & Payment Options\nSeveral payment and ordering options can be configured:\n\n- Online credit/debit card checkout via Stripe\n- Direct PayPal checkout\n- Bank transfer and invoice requests\n- Cheques and postal want-lists\n\nFeel free to get in touch if you have any questions about specific items in the catalog!'
	},
	contactPage: {
		headline: 'Contact Omnix Storefront',
		bodyMarkdown:
			'Have a question about an item in our catalog, want to arrange an alternative payment method, or have a specific item on your want-list? Drop us a message below.\n\nWe are always pleased to assist fellow collectors with inquiries, order requests, and collection want-lists.',
		publicEmail: 'info@example.com',
		locationSummary: 'United Kingdom',
		enableGeneralInquiryForm: true
	},
	termsPage: {
		headline: 'Terms and Conditions',
		termsMarkdown:
			'1. All coins are subject to availability and prior sale. Cheques at this time should be made payable to M. Bavey.\n2. All coins are guaranteed genuine.\n3. You may return any coin for any reason within 10 days of receipt.\n4. If you have any questions or need help placing your order, please telephone 07591230232 or email michaelbavey1805@gmail.com. Office hours are Monday to Saturday, 10:00 am to 5:00 pm. If calling outside business hours, please leave a message and your call will be promptly returned.\n5. All coins are shipped via Royal Mail within three business days of an order being placed, unless we are away from the office, in which case the buyer will be notified by email of the dispatch date. We accept no responsibility for items lost in standard post. Registered or insured postage is recommended for higher-value items.\n6. Any and all information collected on this site is kept strictly confidential and will not be sold or disclosed to third parties.\n7. All transactions are in UK Pounds Sterling (£ GBP) unless previously agreed otherwise.\n8. Flat-rate shipping fees: UK £1.25, Europe £4.00, Rest of the World £6.00.\n9. Unfortunately, due to losses in the post, items can no longer be sent to Russia unless it is clearly understood that the buyer accepts all transit risks.',
		shippingAndReturnsMarkdown: '',
		requireTermsAcknowledgementOnInquiry: true
	},
	shippingRates: DEFAULT_SHIPPING_RATES,
	paymentMethods: DEFAULT_PAYMENT_METHODS,
	emailTemplates: {
		dispatchedSubject: '{storeName} — Order {orderNumber} Dispatched',
		dispatchedBody:
			'Hello {customerName},\n\nGreat news! Your order {orderNumber} has been dispatched via {shippingMethod}.{trackingInfo}\n\nThank you for collecting with {storeName}!',
		invoiceSubject: '{storeName} — Invoice Order Received ({orderNumber})',
		invoiceBody:
			'Hello {customerName},\n\nThank you for your order {orderNumber} ({itemCount} item(s), Total: £{totalAmount}).\n\nYour items are reserved while we prepare and send your invoice.\n\nBest regards,\n{storeName}',
		paymentSubject: '{storeName} — Payment Confirmed for Order {orderNumber}',
		paymentBody:
			'Hello {customerName},\n\nWe have received your {paymentMethod} payment of £{totalAmount} for Order {orderNumber}.\n\nYour items are now being prepared for dispatch to:\n{shippingAddress}\n\nBest regards,\n{storeName}'
	}
};

let sqliteInstance: Database.Database | null = null;
let dbInstance: BetterSQLite3Database<typeof schema> | null = null;

const INIT_SQL = `
CREATE TABLE IF NOT EXISTS storefront_config (
	id INTEGER PRIMARY KEY,
	store_name TEXT NOT NULL,
	tagline TEXT NOT NULL,
	logo_image_hash TEXT,
	hero_banner_image_hash TEXT,
	theme_preset TEXT NOT NULL DEFAULT 'OMNIX_CLASSIC',
	accent_color_hex TEXT NOT NULL DEFAULT '#1976D2',
	contact_headline TEXT NOT NULL,
	contact_markdown TEXT NOT NULL,
	public_email TEXT NOT NULL,
	location_summary TEXT NOT NULL,
	enable_general_inquiry_form INTEGER NOT NULL DEFAULT 1,
	terms_headline TEXT NOT NULL,
	terms_markdown TEXT NOT NULL,
	shipping_returns_markdown TEXT NOT NULL,
	require_terms_ack INTEGER NOT NULL DEFAULT 1,
	about_headline TEXT,
	about_markdown TEXT,
	email_templates_json TEXT,
	storefront_api_key_encrypted TEXT,
	pulse_api_key_encrypted TEXT,
	backoffice_sync_json TEXT,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS listings (
	id TEXT PRIMARY KEY,
	inventory_item_id TEXT NOT NULL UNIQUE,
	slug TEXT UNIQUE,
	sku TEXT,
	status TEXT NOT NULL DEFAULT 'ACTIVE',
	target_channel TEXT NOT NULL DEFAULT 'showcase',
	external_listing_id TEXT,
	external_url TEXT,
	asking_price REAL NOT NULL,
	currency TEXT NOT NULL DEFAULT 'GBP',
	pricing_json TEXT NOT NULL,
	item_json TEXT NOT NULL,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS images (
	sha256_hash TEXT PRIMARY KEY,
	mime_type TEXT NOT NULL,
	size_bytes INTEGER NOT NULL,
	storage_key TEXT NOT NULL,
	created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_events (
	event_id TEXT PRIMARY KEY,
	timestamp TEXT NOT NULL,
	type TEXT NOT NULL,
	inventory_item_id TEXT,
	channel TEXT NOT NULL,
	external_listing_id TEXT,
	payload_json TEXT NOT NULL,
	acknowledged_at TEXT
);

CREATE TABLE IF NOT EXISTS adapter_credentials (
	adapter_id TEXT PRIMARY KEY,
	encrypted_credentials_json TEXT NOT NULL,
	access_token TEXT,
	token_expires_at TEXT,
	is_configured INTEGER NOT NULL DEFAULT 0,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS customers (
	id TEXT PRIMARY KEY,
	email TEXT NOT NULL UNIQUE,
	password_hash TEXT NOT NULL,
	name TEXT NOT NULL,
	phone TEXT,
	email_verified INTEGER NOT NULL DEFAULT 0,
	status TEXT NOT NULL DEFAULT 'ACTIVE',
	invoice_requested INTEGER NOT NULL DEFAULT 0,
	invoice_requested_at TEXT,
	invoice_approved INTEGER NOT NULL DEFAULT 0,
	abandoned_locks_count INTEGER NOT NULL DEFAULT 0,
	last_abandoned_lock_at TEXT,
	notes TEXT,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS customer_addresses (
	id TEXT PRIMARY KEY,
	customer_id TEXT NOT NULL,
	label TEXT NOT NULL DEFAULT 'Home',
	recipient_name TEXT NOT NULL,
	line1 TEXT NOT NULL,
	line2 TEXT,
	city TEXT NOT NULL,
	county TEXT,
	postcode TEXT NOT NULL,
	country_code TEXT NOT NULL DEFAULT 'GB',
	country_name TEXT NOT NULL DEFAULT 'United Kingdom',
	is_default INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS customer_sessions (
	id TEXT PRIMARY KEY,
	customer_id TEXT NOT NULL,
	token_hash TEXT NOT NULL UNIQUE,
	expires_at TEXT NOT NULL,
	created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS email_verification_codes (
	id TEXT PRIMARY KEY,
	customer_id TEXT NOT NULL,
	email TEXT NOT NULL,
	purpose TEXT NOT NULL DEFAULT 'VERIFY_EMAIL',
	code_hash TEXT NOT NULL,
	attempts INTEGER NOT NULL DEFAULT 0,
	expires_at TEXT NOT NULL,
	used_at TEXT,
	created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
	id TEXT PRIMARY KEY,
	order_number TEXT NOT NULL UNIQUE,
	customer_id TEXT NOT NULL,
	customer_email TEXT NOT NULL,
	customer_name TEXT NOT NULL,
	status TEXT NOT NULL DEFAULT 'AWAITING_PAYMENT',
	payment_method TEXT NOT NULL,
	payment_reference TEXT,
	subtotal_amount REAL NOT NULL,
	shipping_option_id TEXT NOT NULL,
	shipping_label TEXT NOT NULL,
	shipping_amount REAL NOT NULL,
	tax_amount REAL NOT NULL DEFAULT 0.0,
	tax_label TEXT,
	total_amount REAL NOT NULL,
	currency TEXT NOT NULL DEFAULT 'GBP',
	shipping_address_json TEXT NOT NULL,
	customer_note TEXT,
	invoice_sent_at TEXT,
	paid_at TEXT,
	dispatched_at TEXT,
	tracking_number TEXT,
	tracking_carrier TEXT,
	expires_at TEXT,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_payment_ref_unique ON orders(payment_reference) WHERE payment_reference IS NOT NULL;

CREATE TABLE IF NOT EXISTS order_items (
	id TEXT PRIMARY KEY,
	order_id TEXT NOT NULL,
	inventory_item_id TEXT NOT NULL,
	listing_id TEXT,
	sku TEXT,
	title TEXT NOT NULL,
	price REAL NOT NULL,
	currency TEXT NOT NULL DEFAULT 'GBP',
	primary_image_hash TEXT
);

CREATE TABLE IF NOT EXISTS plugin_config (
	plugin_id TEXT PRIMARY KEY,
	plugin_type TEXT NOT NULL,
	name TEXT NOT NULL,
	description TEXT,
	is_enabled INTEGER NOT NULL DEFAULT 1,
	is_default INTEGER NOT NULL DEFAULT 0,
	config_json TEXT NOT NULL,
	updated_at TEXT NOT NULL
);
`;

export function getDb(): BetterSQLite3Database<typeof schema> {
	if (dbInstance) {
		return dbInstance;
	}

	const isTest = process.env.NODE_ENV === 'test' || process.env.VITEST === 'true';
	const dbPath = isTest ? ':memory:' : process.env.DATABASE_URL || './data/omnix-storefront.db';

	if (dbPath !== ':memory:') {
		mkdirSync(dirname(dbPath), { recursive: true });
	}

	sqliteInstance = new Database(dbPath);
	sqliteInstance.pragma('journal_mode = WAL');
	sqliteInstance.pragma('busy_timeout = 5000');
	sqliteInstance.exec(INIT_SQL);
	try {
		sqliteInstance.exec('ALTER TABLE storefront_config ADD COLUMN public_url TEXT');
	} catch {}
	try {
		sqliteInstance.exec('ALTER TABLE storefront_config ADD COLUMN about_headline TEXT');
	} catch {}
	try {
		sqliteInstance.exec('ALTER TABLE storefront_config ADD COLUMN about_markdown TEXT');
	} catch {}
	try {
		sqliteInstance.exec('ALTER TABLE storefront_config ADD COLUMN price_bands_json TEXT');
	} catch {}
	try {
		sqliteInstance.exec('ALTER TABLE storefront_config ADD COLUMN shipping_rates_json TEXT');
	} catch {}
	try {
		sqliteInstance.exec('ALTER TABLE storefront_config ADD COLUMN payment_methods_json TEXT');
	} catch {}
	try {
		sqliteInstance.exec('ALTER TABLE storefront_config ADD COLUMN smtp_config_json TEXT');
	} catch {}
	try {
		sqliteInstance.exec('ALTER TABLE storefront_config ADD COLUMN email_templates_json TEXT');
	} catch {}
	try {
		sqliteInstance.exec('ALTER TABLE storefront_config ADD COLUMN storefront_api_key_encrypted TEXT');
	} catch {}
	try {
		sqliteInstance.exec('ALTER TABLE storefront_config ADD COLUMN pulse_api_key_encrypted TEXT');
	} catch {}
	try {
		sqliteInstance.exec('ALTER TABLE listings ADD COLUMN slug TEXT');
	} catch {}
	try {
		sqliteInstance.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_listings_slug ON listings(slug)');
	} catch {}
	try {
		sqliteInstance.exec('ALTER TABLE listings ADD COLUMN sku TEXT');
	} catch {}
	try {
		sqliteInstance.exec('CREATE INDEX IF NOT EXISTS idx_listings_sku ON listings(sku)');
	} catch {}
	try {
		sqliteInstance.exec('ALTER TABLE orders ADD COLUMN tax_amount REAL NOT NULL DEFAULT 0.0');
	} catch {}
	try {
		sqliteInstance.exec('ALTER TABLE orders ADD COLUMN tax_label TEXT');
	} catch {}
	try {
		sqliteInstance.exec('ALTER TABLE storefront_config ADD COLUMN backoffice_sync_json TEXT');
	} catch {}
	try {
		sqliteInstance.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_payment_ref_unique ON orders(payment_reference) WHERE payment_reference IS NOT NULL');
	} catch {}
	try {
		sqliteInstance.exec('ALTER TABLE orders ADD COLUMN tracking_carrier TEXT');
	} catch {}

	dbInstance = drizzle(sqliteInstance, { schema });
	ensureListingSlugs(dbInstance);
	ensureDefaultStorefrontConfig(dbInstance);
	pluginRegistry.ensureDefaultPlugins(dbInstance);
	removeLegacyDemoListings(dbInstance);

	return dbInstance;
}

export function resetDbForTesting(): BetterSQLite3Database<typeof schema> {
	if (sqliteInstance) {
		sqliteInstance.close();
	}
	sqliteInstance = new Database(':memory:');
	sqliteInstance.exec(INIT_SQL);
	try {
		sqliteInstance.exec('ALTER TABLE storefront_config ADD COLUMN public_url TEXT');
	} catch {}
	try {
		sqliteInstance.exec('ALTER TABLE storefront_config ADD COLUMN about_headline TEXT');
	} catch {}
	try {
		sqliteInstance.exec('ALTER TABLE storefront_config ADD COLUMN about_markdown TEXT');
	} catch {}
	try {
		sqliteInstance.exec('ALTER TABLE storefront_config ADD COLUMN price_bands_json TEXT');
	} catch {}
	try {
		sqliteInstance.exec('ALTER TABLE storefront_config ADD COLUMN shipping_rates_json TEXT');
	} catch {}
	try {
		sqliteInstance.exec('ALTER TABLE storefront_config ADD COLUMN payment_methods_json TEXT');
	} catch {}
	try {
		sqliteInstance.exec('ALTER TABLE storefront_config ADD COLUMN smtp_config_json TEXT');
	} catch {}
	try {
		sqliteInstance.exec('ALTER TABLE storefront_config ADD COLUMN email_templates_json TEXT');
	} catch {}
	try {
		sqliteInstance.exec('ALTER TABLE storefront_config ADD COLUMN storefront_api_key_encrypted TEXT');
	} catch {}
	try {
		sqliteInstance.exec('ALTER TABLE storefront_config ADD COLUMN pulse_api_key_encrypted TEXT');
	} catch {}
	try {
		sqliteInstance.exec('ALTER TABLE listings ADD COLUMN slug TEXT');
	} catch {}
	try {
		sqliteInstance.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_listings_slug ON listings(slug)');
	} catch {}
	try {
		sqliteInstance.exec('ALTER TABLE listings ADD COLUMN sku TEXT');
	} catch {}
	try {
		sqliteInstance.exec('CREATE INDEX IF NOT EXISTS idx_listings_sku ON listings(sku)');
	} catch {}
	try {
		sqliteInstance.exec('ALTER TABLE orders ADD COLUMN tax_amount REAL NOT NULL DEFAULT 0.0');
	} catch {}
	try {
		sqliteInstance.exec('ALTER TABLE orders ADD COLUMN tax_label TEXT');
	} catch {}
	try {
		sqliteInstance.exec('ALTER TABLE storefront_config ADD COLUMN backoffice_sync_json TEXT');
	} catch {}
	try {
		sqliteInstance.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_payment_ref_unique ON orders(payment_reference) WHERE payment_reference IS NOT NULL');
	} catch {}
	try {
		sqliteInstance.exec('ALTER TABLE orders ADD COLUMN tracking_carrier TEXT');
	} catch {}
	dbInstance = drizzle(sqliteInstance, { schema });
	ensureListingSlugs(dbInstance);
	ensureDefaultStorefrontConfig(dbInstance);
	pluginRegistry.ensureDefaultPlugins(dbInstance);
	return dbInstance;
}

export function ensureListingSlugs(db: BetterSQLite3Database<typeof schema>): void {
	const unslugged = db.select().from(schema.listings).where(isNull(schema.listings.slug)).all();
	for (const row of unslugged) {
		let title = row.id;
		try {
			const item = JSON.parse(row.itemJson);
			if (item.title) title = item.title;
		} catch {}

		const baseSlug = slugify(title) || row.id;
		let finalSlug = baseSlug;
		let counter = 1;
		while (
			db
				.select()
				.from(schema.listings)
				.where(eq(schema.listings.slug, finalSlug))
				.get()
		) {
			counter++;
			finalSlug = `${baseSlug}-${counter}`;
		}
		db.update(schema.listings)
			.set({ slug: finalSlug })
			.where(eq(schema.listings.id, row.id))
			.run();
	}
}

export function ensureDefaultStorefrontConfig(db: BetterSQLite3Database<typeof schema>): void {
	const existing = db
		.select()
		.from(schema.storefrontConfig)
		.where(eq(schema.storefrontConfig.id, 1))
		.get();

	if (!existing) {
		const now = new Date().toISOString();
		db.insert(schema.storefrontConfig)
			.values({
				id: 1,
				storeName: DEFAULT_STOREFRONT_CONFIG.branding.storeName,
				tagline: DEFAULT_STOREFRONT_CONFIG.branding.tagline,
				logoImageHash: DEFAULT_STOREFRONT_CONFIG.branding.logoImageHash,
				heroBannerImageHash: DEFAULT_STOREFRONT_CONFIG.branding.heroBannerImageHash,
				themePreset: DEFAULT_STOREFRONT_CONFIG.branding.themePreset,
				accentColorHex: DEFAULT_STOREFRONT_CONFIG.branding.accentColorHex,
				contactHeadline: DEFAULT_STOREFRONT_CONFIG.contactPage.headline,
				contactMarkdown: DEFAULT_STOREFRONT_CONFIG.contactPage.bodyMarkdown,
				publicEmail: DEFAULT_STOREFRONT_CONFIG.contactPage.publicEmail,
				locationSummary: DEFAULT_STOREFRONT_CONFIG.contactPage.locationSummary,
				enableGeneralInquiryForm: DEFAULT_STOREFRONT_CONFIG.contactPage.enableGeneralInquiryForm,
				termsHeadline: DEFAULT_STOREFRONT_CONFIG.termsPage.headline,
				termsMarkdown: DEFAULT_STOREFRONT_CONFIG.termsPage.termsMarkdown,
				shippingReturnsMarkdown: DEFAULT_STOREFRONT_CONFIG.termsPage.shippingAndReturnsMarkdown,
				requireTermsAck: DEFAULT_STOREFRONT_CONFIG.termsPage.requireTermsAcknowledgementOnInquiry,
				aboutHeadline: DEFAULT_STOREFRONT_CONFIG.aboutPage.headline,
				aboutMarkdown: DEFAULT_STOREFRONT_CONFIG.aboutPage.bodyMarkdown,
				updatedAt: now
			})
			.run();
	} else {
		// Revert deprecated legacy default store name and headlines to generic defaults if unchanged
		const updates: Partial<typeof schema.storefrontConfig.$inferInsert> = {};
		if (existing.storeName === 'Coins on a Budget') {
			updates.storeName = DEFAULT_STOREFRONT_CONFIG.branding.storeName;
		}
		if (
			existing.tagline === 'Affordable British & World Coins and Stamps' ||
			existing.tagline === 'Affordable Coins and More'
		) {
			updates.tagline = DEFAULT_STOREFRONT_CONFIG.branding.tagline;
		}
		if (existing.contactHeadline === 'Contact Coins on a Budget') {
			updates.contactHeadline = DEFAULT_STOREFRONT_CONFIG.contactPage.headline;
		}
		if (existing.aboutHeadline === 'About Coins on a Budget') {
			updates.aboutHeadline = DEFAULT_STOREFRONT_CONFIG.aboutPage.headline;
		}
		if (existing.publicEmail === 'michaelbavey1805@gmail.com') {
			updates.publicEmail = DEFAULT_STOREFRONT_CONFIG.contactPage.publicEmail;
		}
		if (!existing.aboutHeadline) {
			updates.aboutHeadline = DEFAULT_STOREFRONT_CONFIG.aboutPage.headline;
		}
		if (!existing.aboutMarkdown) {
			updates.aboutMarkdown = DEFAULT_STOREFRONT_CONFIG.aboutPage.bodyMarkdown;
		}
		// Migrate legacy unencrypted sensitive credentials to AES-256-GCM
		if (existing.paymentMethodsJson && !isEncrypted(existing.paymentMethodsJson)) {
			updates.paymentMethodsJson = encryptPayload(existing.paymentMethodsJson);
		}
		if (existing.smtpConfigJson && !isEncrypted(existing.smtpConfigJson)) {
			updates.smtpConfigJson = encryptPayload(existing.smtpConfigJson);
		}
		if (existing.storefrontApiKeyEncrypted && !isEncrypted(existing.storefrontApiKeyEncrypted)) {
			updates.storefrontApiKeyEncrypted = encryptPayload(existing.storefrontApiKeyEncrypted);
		}
		if (existing.pulseApiKeyEncrypted && !isEncrypted(existing.pulseApiKeyEncrypted)) {
			updates.pulseApiKeyEncrypted = encryptPayload(existing.pulseApiKeyEncrypted);
		}
		if (Object.keys(updates).length > 0) {
			updates.updatedAt = new Date().toISOString();
			db.update(schema.storefrontConfig)
				.set(updates)
				.where(eq(schema.storefrontConfig.id, 1))
				.run();
		}
	}
}

export function getStorefrontConfigPayload(
	db: BetterSQLite3Database<typeof schema> = getDb()
): StorefrontConfigPayload {
	ensureDefaultStorefrontConfig(db);
	const row = db
		.select()
		.from(schema.storefrontConfig)
		.where(eq(schema.storefrontConfig.id, 1))
		.get()!;

	return {
		branding: {
			storeName: row.storeName,
			tagline: row.tagline,
			publicUrl: row.publicUrl ?? null,
			logoImageHash: row.logoImageHash ?? null,
			heroBannerImageHash: row.heroBannerImageHash ?? null,
			themePreset: (row.themePreset as StorefrontConfigPayload['branding']['themePreset']) || 'HERITAGE_GOLD',
			accentColorHex: row.accentColorHex
		},
		aboutPage: {
			headline: row.aboutHeadline || DEFAULT_STOREFRONT_CONFIG.aboutPage.headline,
			bodyMarkdown: row.aboutMarkdown || DEFAULT_STOREFRONT_CONFIG.aboutPage.bodyMarkdown
		},
		contactPage: {
			headline: row.contactHeadline,
			bodyMarkdown: row.contactMarkdown,
			publicEmail: row.publicEmail,
			locationSummary: row.locationSummary,
			enableGeneralInquiryForm: Boolean(row.enableGeneralInquiryForm)
		},
		termsPage: {
			headline: row.termsHeadline,
			termsMarkdown: row.termsMarkdown,
			shippingAndReturnsMarkdown: row.shippingReturnsMarkdown,
			requireTermsAcknowledgementOnInquiry: Boolean(row.requireTermsAck)
		},
		priceBands: row.priceBandsJson ? (JSON.parse(row.priceBandsJson) as PriceBandConfig[]) : undefined,
		shippingRates: pluginRegistry.getFlatRateShippingConfig(db),
		paymentMethods: (() => {
			if (!row.paymentMethodsJson) {
				return { ...DEFAULT_PAYMENT_METHODS };
			}
			try {
				const decrypted = decryptPayload(row.paymentMethodsJson);
				if (!decrypted) return { ...DEFAULT_PAYMENT_METHODS };
				const parsed = JSON.parse(decrypted) as Partial<PaymentMethodConfig>;
				return {
					enableStripe: parsed.enableStripe ?? DEFAULT_PAYMENT_METHODS.enableStripe,
					enablePaypal: parsed.enablePaypal ?? DEFAULT_PAYMENT_METHODS.enablePaypal,
					enableInvoice: parsed.enableInvoice ?? DEFAULT_PAYMENT_METHODS.enableInvoice,
					paypalEnvironment: parsed.paypalEnvironment,
					paypalClientId: parsed.paypalClientId,
					paypalClientSecret: parsed.paypalClientSecret,
					stripePublishableKey: parsed.stripePublishableKey,
					stripeSecretKey: parsed.stripeSecretKey,
					invoicePrefix: parsed.invoicePrefix ?? DEFAULT_PAYMENT_METHODS.invoicePrefix,
					invoiceDueDays: parsed.invoiceDueDays ?? DEFAULT_PAYMENT_METHODS.invoiceDueDays,
					invoiceVatNumber: parsed.invoiceVatNumber,
					bankName: parsed.bankName ?? DEFAULT_PAYMENT_METHODS.bankName,
					bankAccountName: parsed.bankAccountName ?? DEFAULT_PAYMENT_METHODS.bankAccountName,
					bankSortCode: parsed.bankSortCode ?? DEFAULT_PAYMENT_METHODS.bankSortCode,
					bankAccountNumber: parsed.bankAccountNumber ?? DEFAULT_PAYMENT_METHODS.bankAccountNumber,
					bankIban: parsed.bankIban,
					invoiceFooterNote: parsed.invoiceFooterNote ?? DEFAULT_PAYMENT_METHODS.invoiceFooterNote
				};
			} catch {
				return { ...DEFAULT_PAYMENT_METHODS };
			}
		})(),
		smtpConfig: (() => {
			if (!row.smtpConfigJson) return undefined;
			try {
				const decrypted = decryptPayload(row.smtpConfigJson);
				if (!decrypted) return undefined;
				return JSON.parse(decrypted) as SmtpServerConfig;
			} catch {
				return undefined;
			}
		})(),
		emailTemplates: (() => {
			if (!row.emailTemplatesJson) {
				return DEFAULT_STOREFRONT_CONFIG.emailTemplates;
			}
			try {
				const parsed = JSON.parse(row.emailTemplatesJson) as Partial<EmailTemplatesConfig>;
				return {
					...DEFAULT_STOREFRONT_CONFIG.emailTemplates,
					...parsed
				};
			} catch {
				return DEFAULT_STOREFRONT_CONFIG.emailTemplates;
			}
		})()
	};
}

export type PublicPaymentMethodConfig = Pick<
	PaymentMethodConfig,
	| 'enableStripe'
	| 'enablePaypal'
	| 'enableInvoice'
	| 'paypalEnvironment'
	| 'paypalClientId'
	| 'stripePublishableKey'
	| 'invoicePrefix'
	| 'invoiceDueDays'
	| 'invoiceFooterNote'
>;

export type PublicStorefrontConfigPayload = Omit<StorefrontConfigPayload, 'paymentMethods' | 'smtpConfig'> & {
	paymentMethods?: PublicPaymentMethodConfig;
};

export function sanitizePaymentMethodsForPublic(
	paymentMethods?: PaymentMethodConfig
): PublicPaymentMethodConfig | undefined {
	if (!paymentMethods) return undefined;
	return {
		enableStripe: paymentMethods.enableStripe,
		enablePaypal: paymentMethods.enablePaypal,
		enableInvoice: paymentMethods.enableInvoice,
		paypalEnvironment: paymentMethods.paypalEnvironment,
		paypalClientId: paymentMethods.paypalClientId,
		stripePublishableKey: paymentMethods.stripePublishableKey,
		invoicePrefix: paymentMethods.invoicePrefix,
		invoiceDueDays: paymentMethods.invoiceDueDays,
		invoiceFooterNote: paymentMethods.invoiceFooterNote
	};
}

export function getPublicStorefrontConfigPayload(
	db: BetterSQLite3Database<typeof schema> = getDb()
): PublicStorefrontConfigPayload {
	const { paymentMethods, smtpConfig: _smtpConfig, ...rest } = getStorefrontConfigPayload(db);
	return {
		...rest,
		paymentMethods: sanitizePaymentMethodsForPublic(paymentMethods)
	};
}

const LEGACY_DEMO_IDS = [
	'lst_01J9A88B2C0000000000000001',
	'lst_01J9A88B2C0000000000000002',
	'lst_01J9A88B2C0000000000000003',
	'lst_01J9A88B2C0000000000000004',
	'lst_01J9A88B2C0000000000000005'
];

export function removeLegacyDemoListings(db: BetterSQLite3Database<typeof schema>): void {
	try {
		for (const id of LEGACY_DEMO_IDS) {
			db.delete(schema.listings).where(eq(schema.listings.id, id)).run();
		}
	} catch {}
}
