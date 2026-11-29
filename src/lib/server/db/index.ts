// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { eq, isNull } from 'drizzle-orm';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import * as schema from './schema';
import { slugify } from '../../utils/slug';
import {
	isAnnouncementExpired,
	normalizeAnnouncementStyle,
	sanitizeAnnouncementExpiresAt,
	sanitizeAnnouncementLinkUrl
} from '../../utils/announcement';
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
import {
	DEFAULT_PAYMENT_METHODS,
	DEFAULT_STOREFRONT_CONFIG,
	type EmailTemplatesConfig,
	type PaymentMethodConfig,
	type SmtpServerConfig,
	type StorefrontAnnouncementBanner,
	type StorefrontConfigPayload
} from './defaults';
export {
	DEFAULT_PAYMENT_METHODS,
	DEFAULT_STOREFRONT_CONFIG,
	type EmailTemplatesConfig,
	type PaymentMethodConfig,
	type SmtpServerConfig,
	type StorefrontAnnouncementBanner,
	type StorefrontConfigPayload
};
import { initializeDatabaseSchema, LATEST_SCHEMA_VERSION } from './migrations';
import { isTestEnvironment } from '../utils/runtimeEnv';
export { initializeDatabaseSchema, LATEST_SCHEMA_VERSION };

let sqliteInstance: Database.Database | null = null;
let dbInstance: BetterSQLite3Database<typeof schema> | null = null;

function bootstrapDbInstance(sqlite: Database.Database, removeDemoListings: boolean): BetterSQLite3Database<typeof schema> {
	initializeDatabaseSchema(sqlite);
	const db = drizzle(sqlite, { schema });
	ensureListingSlugs(db);
	ensureDefaultStorefrontConfig(db);
	pluginRegistry.ensureDefaultPlugins(db);
	if (removeDemoListings) {
		removeLegacyDemoListings(db);
	}
	return db;
}

export function getDb(): BetterSQLite3Database<typeof schema> {
	if (dbInstance) {
		return dbInstance;
	}

	const isTest = isTestEnvironment();
	const dbPath = isTest ? ':memory:' : process.env.DATABASE_URL || './data/omnix-storefront.db';

	if (dbPath !== ':memory:') {
		mkdirSync(dirname(dbPath), { recursive: true });
	}

	sqliteInstance = new Database(dbPath);
	sqliteInstance.pragma('journal_mode = WAL');
	sqliteInstance.pragma('busy_timeout = 5000');

	dbInstance = bootstrapDbInstance(sqliteInstance, true);
	return dbInstance;
}

export function resetDbForTesting(): BetterSQLite3Database<typeof schema> {
	if (sqliteInstance) {
		sqliteInstance.close();
	}
	sqliteInstance = new Database(':memory:');
	dbInstance = bootstrapDbInstance(sqliteInstance, false);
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
		return;
	}

	const updates: Partial<typeof schema.storefrontConfig.$inferInsert> = {};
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

export function getStorefrontConfigPayload(
	db: BetterSQLite3Database<typeof schema> = getDb()
): StorefrontConfigPayload {
	const row = db
		.select()
		.from(schema.storefrontConfig)
		.where(eq(schema.storefrontConfig.id, 1))
		.get();

	const shippingRates = pluginRegistry.getFlatRateShippingConfig(db);

	if (!row) {
		return {
			...DEFAULT_STOREFRONT_CONFIG,
			shippingRates,
			paymentMethods: { ...DEFAULT_PAYMENT_METHODS }
		};
	}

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
		shippingRates,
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
					paypalWebhookId: parsed.paypalWebhookId,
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
		})(),
		announcement: (() => {
			if (!row.announcementJson) return null;
			try {
				const parsed = JSON.parse(row.announcementJson) as Partial<StorefrontAnnouncementBanner>;
				return {
					enabled: Boolean(parsed.enabled),
					message: typeof parsed.message === 'string' ? parsed.message : '',
					style: normalizeAnnouncementStyle(parsed.style),
					linkLabel: typeof parsed.linkLabel === 'string' && parsed.linkLabel.trim() ? parsed.linkLabel.trim() : null,
					linkUrl: sanitizeAnnouncementLinkUrl(parsed.linkUrl),
					expiresAt: sanitizeAnnouncementExpiresAt(parsed.expiresAt)
				};
			} catch {
				return null;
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
	paymentMethods?: PaymentMethodConfig,
	nodeEnv: string | undefined = process.env.NODE_ENV
): PublicPaymentMethodConfig | undefined {
	if (!paymentMethods) return undefined;
	const enableStripe = nodeEnv === 'production' ? false : paymentMethods.enableStripe;
	return {
		enableStripe,
		enablePaypal: paymentMethods.enablePaypal,
		enableInvoice: paymentMethods.enableInvoice,
		paypalEnvironment: paymentMethods.paypalEnvironment,
		paypalClientId: paymentMethods.paypalClientId,
		stripePublishableKey: enableStripe ? paymentMethods.stripePublishableKey : undefined,
		invoicePrefix: paymentMethods.invoicePrefix,
		invoiceDueDays: paymentMethods.invoiceDueDays,
		invoiceFooterNote: paymentMethods.invoiceFooterNote
	};
}

export function getPublicStorefrontConfigPayload(
	db: BetterSQLite3Database<typeof schema> = getDb(),
	now: Date = new Date()
): PublicStorefrontConfigPayload {
	const { paymentMethods, smtpConfig: _smtpConfig, announcement, ...rest } = getStorefrontConfigPayload(db);
	const activeAnnouncement =
		announcement && announcement.enabled && announcement.message.trim() && !isAnnouncementExpired(announcement.expiresAt, now)
			? announcement
			: null;
	return {
		...rest,
		announcement: activeAnnouncement,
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
