import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { eq, isNull } from 'drizzle-orm';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import * as schema from './schema';
import { slugify } from '../../utils/slug';
import type { PriceBandConfig } from '../../utils/priceBands';
export type { PriceBandConfig } from '../../utils/priceBands';

export interface ShippingRateOption {
	id: string;
	label: string;
	amount: number;
}

export interface ShippingRateConfig {
	options: ShippingRateOption[];
	ukRate: number;
	europeRate: number;
	restOfWorldRate: number;
	currency: string;
	restrictedDestinationNotice: string;
	minimumBundleValue?: number;
}

export const DEFAULT_SHIPPING_RATE_OPTIONS: ShippingRateOption[] = [
	{ id: 'uk_1st', label: 'Royal Mail 1st Class (UK only)', amount: 1.25 },
	{ id: 'uk_signed', label: 'Royal Mail Signed For (UK only)', amount: 2.95 },
	{ id: 'europe', label: 'Royal Mail (Europe)', amount: 4.0 },
	{ id: 'row', label: 'Royal Mail (Rest of the World)', amount: 6.0 }
];

export const DEFAULT_SHIPPING_RATES: ShippingRateConfig = {
	options: DEFAULT_SHIPPING_RATE_OPTIONS,
	ukRate: 1.25,
	europeRate: 4.0,
	restOfWorldRate: 6.0,
	currency: 'GBP',
	restrictedDestinationNotice:
		'Unfortunately I can no longer because of losses in the post send items to Russia unless it is clearly understood that the buyer stands all losses.',
	minimumBundleValue: 5.0
};

export interface PaymentMethodConfig {
	enableStripe: boolean;
	enablePaypal: boolean;
	enableInvoice: boolean;
}

export const DEFAULT_PAYMENT_METHODS: PaymentMethodConfig = {
	enableStripe: true,
	enablePaypal: true,
	enableInvoice: true
};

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
		logoImageHash: string | null;
		heroBannerImageHash: string | null;
		themePreset: 'OMNIX_CLASSIC' | 'HERITAGE_GOLD' | 'ROYAL_NAVY' | 'PHILATELIC_CRIMSON' | 'MODERN_SLATE';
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
	emailTemplates?: EmailTemplatesConfig;
}

export const DEFAULT_STOREFRONT_CONFIG: StorefrontConfigPayload = {
	branding: {
		storeName: 'Coins on a Budget',
		tagline: 'Affordable British & World Coins and Stamps',
		logoImageHash: null,
		heroBannerImageHash: null,
		themePreset: 'OMNIX_CLASSIC',
		accentColorHex: '#1976D2'
	},
	aboutPage: {
		headline: 'About Coins on a Budget',
		bodyMarkdown:
			'![Michael Bavey|right](/bav_1.jpg)\n\nThrough my early collecting years, being on a very limited budget, I was constantly being pushed towards buying coins I simply could not afford—even though I would dearly have loved to have owned them.\n\nI then discovered that I could buy coins a couple of grades down at far more affordable prices, allowing me to build a rewarding collection and keep my interest thriving. I remain true to that founding ideal today, helping fellow collectors start and expand their collections at fair, realistic prices.\n\n### Regular Upgrades & New Arrivals\n- If I come across a higher-grade example of a coin than one already listed on the site, I replace it with the better example, so keep an eye out for updates.\n- The mini-collections of stamps I started are progressing well, and I will continue expanding them as time permits.\n\n### Ordering & Payment Options\nI want to make acquiring coins as straightforward and comfortable as possible. Several payment options are available:\n\n- PayPal and online checkout at the site.\n- Bank transfer can easily be arranged; simply drop me a line or telephone.\n- Cheques, postal orders, and cash are always welcome.\n\n> *Prefer not to use the online checkout?*\n> Feel free to pop your want-list in the post with a cheque or postal order, or ask for a direct PayPal invoice. I am very happy to handle orders this way to make it easier to buy the coins of your choice—you will not be the only one!\n\n### International Orders Note\nPlease note that PayPal does not operate in certain countries; with that in mind, those destinations have been removed from automated checkout. A list of coins from those countries can be included with your order and settled via alternative payment methods.\n\n---\n\nMichael Bavey  \n*Coins on a Budget*'
	},
	contactPage: {
		headline: 'Contact Coins on a Budget',
		bodyMarkdown:
			'Have a question about a coin or stamp, want to arrange an alternative payment method, or have a specific item on your want-list? Drop me a message below or send an email.\n\nI am always happy to help fellow collectors with inquiries, postal orders, and collection want-lists.',
		publicEmail: 'michaelbavey1805@gmail.com',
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
	total_amount REAL NOT NULL,
	currency TEXT NOT NULL DEFAULT 'GBP',
	shipping_address_json TEXT NOT NULL,
	customer_note TEXT,
	invoice_sent_at TEXT,
	paid_at TEXT,
	dispatched_at TEXT,
	tracking_number TEXT,
	expires_at TEXT,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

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
		sqliteInstance.exec('ALTER TABLE storefront_config ADD COLUMN email_templates_json TEXT');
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

	dbInstance = drizzle(sqliteInstance, { schema });
	ensureListingSlugs(dbInstance);
	ensureDefaultStorefrontConfig(dbInstance);

	if (!isTest && process.env.SEED_DEMO !== 'false') {
		seedDemoCatalogIfEmpty(dbInstance);
	}

	return dbInstance;
}

export function resetDbForTesting(): BetterSQLite3Database<typeof schema> {
	if (sqliteInstance) {
		sqliteInstance.close();
	}
	sqliteInstance = new Database(':memory:');
	sqliteInstance.exec(INIT_SQL);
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
		sqliteInstance.exec('ALTER TABLE storefront_config ADD COLUMN email_templates_json TEXT');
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
	dbInstance = drizzle(sqliteInstance, { schema });
	ensureListingSlugs(dbInstance);
	ensureDefaultStorefrontConfig(dbInstance);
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
	} else if (!existing.aboutHeadline || !existing.aboutMarkdown) {
		db.update(schema.storefrontConfig)
			.set({
				aboutHeadline: existing.aboutHeadline || DEFAULT_STOREFRONT_CONFIG.aboutPage.headline,
				aboutMarkdown: existing.aboutMarkdown || DEFAULT_STOREFRONT_CONFIG.aboutPage.bodyMarkdown
			})
			.where(eq(schema.storefrontConfig.id, 1))
			.run();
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
		shippingRates: (() => {
			if (!row.shippingRatesJson) {
				return {
					...DEFAULT_SHIPPING_RATES,
					options: [...DEFAULT_SHIPPING_RATE_OPTIONS]
				};
			}
			try {
				const parsed = JSON.parse(row.shippingRatesJson) as Partial<ShippingRateConfig>;
				const options =
					Array.isArray(parsed.options) && parsed.options.length > 0
						? parsed.options
						: [...DEFAULT_SHIPPING_RATE_OPTIONS];
				return {
					...DEFAULT_SHIPPING_RATES,
					...parsed,
					options,
					restrictedDestinationNotice:
						parsed.restrictedDestinationNotice ?? DEFAULT_SHIPPING_RATES.restrictedDestinationNotice
				};
			} catch {
				return {
					...DEFAULT_SHIPPING_RATES,
					options: [...DEFAULT_SHIPPING_RATE_OPTIONS]
				};
			}
		})(),
		paymentMethods: (() => {
			if (!row.paymentMethodsJson) {
				return { ...DEFAULT_PAYMENT_METHODS };
			}
			try {
				const parsed = JSON.parse(row.paymentMethodsJson) as Partial<PaymentMethodConfig>;
				return {
					enableStripe: parsed.enableStripe ?? DEFAULT_PAYMENT_METHODS.enableStripe,
					enablePaypal: parsed.enablePaypal ?? DEFAULT_PAYMENT_METHODS.enablePaypal,
					enableInvoice: parsed.enableInvoice ?? DEFAULT_PAYMENT_METHODS.enableInvoice
				};
			} catch {
				return { ...DEFAULT_PAYMENT_METHODS };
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

function seedDemoCatalogIfEmpty(db: BetterSQLite3Database<typeof schema>): void {
	const existingListings = db.select().from(schema.listings).limit(1).all();
	if (existingListings.length > 0) return;

	const now = new Date().toISOString();
	const sampleListings = [
		{
			id: 'lst_01J9A88B2C0000000000000001',
			inventoryItemId: 'inv_8f92a1c0-4b3d-4e1a-9c2b-112233445566',
			slug: '1902-great-britain-edward-vii-gold-sovereign-matte-proof',
			status: 'ACTIVE',
			targetChannel: 'ebay',
			externalListingId: '123456789012',
			externalUrl: 'https://www.ebay.co.uk/itm/123456789012',
			askingPrice: 485.0,
			currency: 'GBP',
			pricingJson: JSON.stringify({
				askingPrice: 485.0,
				currency: 'GBP',
				listingFormat: 'FIXED_PRICE',
				bestOffer: {
					enabled: true,
					autoAcceptPrice: 465.0,
					minimumOfferPrice: 440.0
				}
			}),
			itemJson: JSON.stringify({
				title: '1902 Great Britain Edward VII Gold Sovereign - Matte Proof',
				categoryCode: 'COINS',
				countryCode: 'GB',
				countryName: 'Great Britain',
				section: 'Milled Gold (Edward VII)',
				set: '1902 Coronation Proof Set',
				theme: 'Coronations & Monarchs',
				issueYear: 1902,
				faceValue: '1 Sovereign',
				conditionCode: 'PF62',
				conditionName: 'Proof 62',
				certification: {
					service: 'PCGS',
					certNumber: '45891203',
					grade: 'PR62',
					verificationUrl: 'https://www.pcgs.com/cert/45891203'
				},
				catalogReferences: [
					{ publisher: 'KM', code: '805' },
					{ publisher: 'Spink', code: '3969' }
				],
				dataSource: {
					provider: 'COLNECT',
					externalId: '149823'
				},
				attributes: {
					metal: 'Gold (.917)',
					weightGrams: 7.988,
					diameterMm: 22.05,
					monarch: 'Edward VII',
					mint: 'Royal Mint (London)'
				},
				sellerNotes: 'Attractive matte surfaces with crisp edge milling. Slab is scratch-free.',
				imageHashes: [
					{
						hash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
						role: 'PRIMARY_OBVERSE',
						caption: 'Obverse — Edward VII Bare Head Right'
					},
					{
						hash: '8f434346648f6b96df89dda901c5176b10a6d83961dd3c1ac88b59b2dc327aa4',
						role: 'REVERSE',
						caption: 'Reverse — St George & Dragon (Pistrucci)'
					}
				]
			}),
			createdAt: now,
			updatedAt: now
		},
		{
			id: 'lst_01J9A88B2C0000000000000002',
			inventoryItemId: 'inv_3c44b2a1-9012-4d3e-8f11-998877665544',
			slug: '1887-great-britain-queen-victoria-jubilee-head-silver-crown',
			status: 'ACTIVE',
			targetChannel: 'colnect',
			externalListingId: 'cln_149899',
			externalUrl: 'https://colnect.com/en/coins/coin/149899',
			askingPrice: 125.0,
			currency: 'GBP',
			pricingJson: JSON.stringify({
				askingPrice: 125.0,
				currency: 'GBP',
				listingFormat: 'FIXED_PRICE'
			}),
			itemJson: JSON.stringify({
				title: '1887 Great Britain Queen Victoria Jubilee Head Silver Crown',
				categoryCode: 'COINS',
				countryCode: 'GB',
				countryName: 'Great Britain',
				section: 'Victorian Milled',
				set: 'Jubilee Head Series',
				theme: 'Royal Portraits',
				issueYear: 1887,
				faceValue: '1 Crown (5 Shillings)',
				conditionCode: 'EF',
				conditionName: 'Extremely Fine',
				certification: {
					service: 'RAW',
					certNumber: '',
					grade: 'EF'
				},
				catalogReferences: [{ publisher: 'Spink', code: '3921' }],
				dataSource: {
					provider: 'COLNECT',
					externalId: '149899'
				},
				attributes: {
					metal: 'Silver (.925)',
					weightGrams: 28.28,
					diameterMm: 38.61,
					monarch: 'Victoria',
					mint: 'Royal Mint (London)'
				},
				sellerNotes: 'Cabinet toned with subtle steel-blue peripheral iridescence.',
				imageHashes: [
					{
						hash: '1111111111111111111111111111111111111111111111111111111111111111',
						role: 'PRIMARY_OBVERSE',
						caption: 'Obverse — Victoria Jubilee Bust'
					},
					{
						hash: '2222222222222222222222222222222222222222222222222222222222222222',
						role: 'REVERSE',
						caption: 'Reverse — St George Slaying the Dragon'
					}
				]
			}),
			createdAt: now,
			updatedAt: now
		},
		{
			id: 'lst_01J9A88B2C0000000000000003',
			inventoryItemId: 'inv_7a11c3d2-5544-4a2b-9c88-776655443322',
			slug: '1947-bank-of-england-pound-5-white-note-peppiatt-london',
			status: 'ACTIVE',
			targetChannel: 'showcase',
			externalListingId: 'lst_01J9A88B2C0000000000000003',
			externalUrl: '/item/1947-bank-of-england-pound-5-white-note-peppiatt-london',
			askingPrice: 340.0,
			currency: 'GBP',
			pricingJson: JSON.stringify({
				askingPrice: 340.0,
				currency: 'GBP',
				listingFormat: 'FIXED_PRICE'
			}),
			itemJson: JSON.stringify({
				title: '1947 Bank of England £5 White Note — Peppiatt (London)',
				categoryCode: 'BANKNOTES',
				countryCode: 'GB',
				countryName: 'Great Britain',
				section: 'White Notes',
				set: 'Operation Bernhard Era',
				theme: 'Classic British Currency',
				issueYear: 1947,
				faceValue: '£5',
				conditionCode: 'PMG58',
				conditionName: 'Choice About Uncirculated 58 EPQ',
				certification: {
					service: 'PMG',
					certNumber: '8019234-004',
					grade: '58 EPQ',
					verificationUrl: 'https://www.pmgnotes.com/certlookup/8019234-004/58/'
				},
				catalogReferences: [{ publisher: 'Pick', code: '343' }],
				attributes: {
					issuer: 'Bank of England',
					pickNumber: 'P-343',
					chiefCashier: 'Kenneth O. Peppiatt',
					watermark: 'Britannia'
				},
				sellerNotes: 'Crisp original paper with full deckled edges and bold black ink.',
				imageHashes: [
					{
						hash: '3333333333333333333333333333333333333333333333333333333333333333',
						role: 'PRIMARY_OBVERSE',
						caption: 'Front — Bank of England White Five Pound Note'
					},
					{
						hash: '4444444444444444444444444444444444444444444444444444444444444444',
						role: 'REVERSE',
						caption: 'Back — Uniface Reverse with Bank Stamp'
					}
				]
			}),
			createdAt: now,
			updatedAt: now
		},
		{
			id: 'lst_01J9A88B2C0000000000000004',
			inventoryItemId: 'inv_9d88e7f6-1122-4c3b-8a99-001122334455',
			slug: '1840-great-britain-1d-penny-black-plate-4-lettering-q-j-four-full-margins',
			status: 'ACTIVE',
			targetChannel: 'ebay',
			externalListingId: '123456789099',
			externalUrl: 'https://www.ebay.co.uk/itm/123456789099',
			askingPrice: 290.0,
			currency: 'GBP',
			pricingJson: JSON.stringify({
				askingPrice: 290.0,
				currency: 'GBP',
				listingFormat: 'FIXED_PRICE'
			}),
			itemJson: JSON.stringify({
				title: '1840 Great Britain 1d Penny Black Plate 4 (Lettering Q-J) Four Full Margins',
				categoryCode: 'STAMPS',
				countryCode: 'GB',
				countryName: 'Great Britain',
				section: 'Line-Engraved Victorian',
				set: 'Penny Black Plate 4',
				theme: 'World First Stamp Classics',
				issueYear: 1840,
				faceValue: '1d (One Penny)',
				conditionCode: 'VF_USED',
				conditionName: 'Very Fine Used (Red Maltese Cross)',
				catalogReferences: [
					{ publisher: 'SG', code: '2' },
					{ publisher: 'Scott', code: '1' }
				],
				attributes: {
					era: 'Queen Victoria (Line Engraved)',
					perforation: 'Imperforate',
					gumCondition: 'Used',
					scottSgNumber: 'SG 2 / Scott 1',
					plate: 'Plate 4'
				},
				sellerNotes: 'Clear four-margin example cancelled with a neat ruby-red Maltese Cross.',
				imageHashes: [
					{
						hash: '5555555555555555555555555555555555555555555555555555555555555555',
						role: 'PRIMARY_OBVERSE',
						caption: 'Front — 1840 1d Penny Black (Q-J) with Red Maltese Cross'
					},
					{
						hash: '6666666666666666666666666666666666666666666666666666666666666666',
						role: 'REVERSE',
						caption: 'Back — Small Crown Watermark & Clean Paper'
					}
				]
			}),
			createdAt: now,
			updatedAt: now
		},
		{
			id: 'lst_01J9A88B2C0000000000000005',
			inventoryItemId: 'inv_1a2b3c4d-5e6f-7a8b-9c0d-112233445566',
			slug: 'ah1310-1893-persia-qajar-nasir-al-din-shah-silver-5-qirans',
			status: 'ACTIVE',
			targetChannel: 'showcase',
			externalListingId: 'lst_01J9A88B2C0000000000000005',
			externalUrl: '/item/ah1310-1893-persia-qajar-nasir-al-din-shah-silver-5-qirans',
			askingPrice: 195.0,
			currency: 'GBP',
			pricingJson: JSON.stringify({
				askingPrice: 195.0,
				currency: 'GBP',
				listingFormat: 'FIXED_PRICE'
			}),
			itemJson: JSON.stringify({
				title: 'AH1310 (1893) Persia Qajar Nasir al-Din Shah Silver 5 Qirans',
				categoryCode: 'COINS',
				countryCode: 'IR',
				countryName: 'Iran (Persia)',
				section: 'Qajar Dynasty',
				set: 'Imperial Lion and Sun Series',
				theme: 'Persian Numismatics',
				issueYear: 1893,
				faceValue: '5 Qirans',
				conditionCode: 'VF35',
				conditionName: 'Very Fine 35',
				catalogReferences: [{ publisher: 'KM', code: '976' }],
				attributes: {
					metal: 'Silver (.900)',
					weightGrams: 23.0,
					diameterMm: 36.0,
					monarch: 'Nasir al-Din Shah Qajar',
					mint: 'Tehran'
				},
				sellerNotes: 'Crisp Lion and Sun emblem holding curved scimitar with bright crown. Direct reserve available via PayPal request, cheque, or postal order.',
				imageHashes: [
					{
						hash: '7777777777777777777777777777777777777777777777777777777777777777',
						role: 'PRIMARY_OBVERSE',
						caption: 'Obverse — Radiate Lion and Sun with Scimitar and Qajar Crown'
					},
					{
						hash: '8888888888888888888888888888888888888888888888888888888888888888',
						role: 'REVERSE',
						caption: 'Reverse — Persian Inscription & Date AH1310 within Wreath'
					}
				]
			}),
			createdAt: now,
			updatedAt: now
		}
	];

	for (const listing of sampleListings) {
		db.insert(schema.listings).values(listing).run();
	}
}
