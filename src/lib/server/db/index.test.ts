// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import {
	DEFAULT_PAYMENT_METHODS,
	DEFAULT_STOREFRONT_CONFIG,
	getDb,
	getPublicStorefrontConfigPayload,
	getStorefrontConfigPayload,
	initializeDatabaseSchema,
	LATEST_SCHEMA_VERSION,
	resetDbForTesting,
	sanitizePaymentMethodsForPublic
} from './index';
import * as schema from './schema';

function getTableColumns(sqlite: Database.Database, tableName: string): string[] {
	const rows = sqlite.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name: string }>;
	return rows.map((r) => r.name);
}

describe('Database Schema, Migrations, and Storefront Defaults', () => {
	beforeEach(() => {
		resetDbForTesting();
	});

	it('creates all schema.ts columns and sets PRAGMA user_version on fresh DB', () => {
		const sqlite = new Database(':memory:');
		initializeDatabaseSchema(sqlite);

		const version = sqlite.pragma('user_version', { simple: true }) as number;
		expect(version).toBe(LATEST_SCHEMA_VERSION);
		expect(version).toBe(4);

		const sfCols = getTableColumns(sqlite, 'storefront_config');
		expect(sfCols).toEqual(
			expect.arrayContaining([
				'public_url',
				'about_headline',
				'about_markdown',
				'price_bands_json',
				'shipping_rates_json',
				'payment_methods_json',
				'smtp_config_json',
				'email_templates_json',
				'announcement_json',
				'storefront_api_key_encrypted',
				'storefront_api_key_rotated_at',
				'storefront_api_key_previous_encrypted',
				'storefront_api_key_grace_until',
				'pulse_api_key_encrypted',
				'backoffice_sync_json'
			])
		);

		const listingCols = getTableColumns(sqlite, 'listings');
		expect(listingCols).toEqual(expect.arrayContaining(['slug', 'sku']));

		const orderCols = getTableColumns(sqlite, 'orders');
		expect(orderCols).toEqual(
			expect.arrayContaining(['tax_amount', 'tax_label', 'tracking_carrier'])
		);

		const indexRows = sqlite
			.prepare("SELECT name FROM sqlite_master WHERE type = 'index'")
			.all() as Array<{ name: string }>;
		const indexNames = indexRows.map((r) => r.name);
		expect(indexNames).toEqual(
			expect.arrayContaining([
				'idx_listings_status_updated',
				'idx_orders_customer_id',
				'idx_orders_status_expires',
				'idx_order_items_order_id',
				'idx_order_items_inventory_item_id',
				'idx_sync_events_ack_event_id'
			])
		);

		sqlite.close();
	});

	it('initializeDatabaseSchema is idempotent when called repeatedly', () => {
		const sqlite = new Database(':memory:');
		expect(sqlite.pragma('user_version', { simple: true })).toBe(0);

		initializeDatabaseSchema(sqlite);
		expect(sqlite.pragma('user_version', { simple: true })).toBe(LATEST_SCHEMA_VERSION);

		initializeDatabaseSchema(sqlite);
		expect(sqlite.pragma('user_version', { simple: true })).toBe(LATEST_SCHEMA_VERSION);
		expect(getTableColumns(sqlite, 'storefront_config')).toContain('announcement_json');

		sqlite.close();
	});

	it('migrates pre-squash user_version=3 databases missing API key rotation columns', () => {
		const sqlite = new Database(':memory:');
		sqlite.exec(`
			CREATE TABLE storefront_config (
				id INTEGER PRIMARY KEY,
				store_name TEXT NOT NULL,
				tagline TEXT NOT NULL,
				public_url TEXT,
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
				price_bands_json TEXT,
				shipping_rates_json TEXT,
				payment_methods_json TEXT,
				smtp_config_json TEXT,
				email_templates_json TEXT,
				announcement_json TEXT,
				storefront_api_key_encrypted TEXT,
				pulse_api_key_encrypted TEXT,
				backoffice_sync_json TEXT,
				updated_at TEXT NOT NULL
			);
		`);
		sqlite.pragma('user_version = 3');

		initializeDatabaseSchema(sqlite);

		expect(sqlite.pragma('user_version', { simple: true })).toBe(LATEST_SCHEMA_VERSION);
		expect(getTableColumns(sqlite, 'storefront_config')).toEqual(
			expect.arrayContaining([
				'storefront_api_key_rotated_at',
				'storefront_api_key_previous_encrypted',
				'storefront_api_key_grace_until'
			])
		);

		sqlite.close();
	});

	it('does not hardcode personal or legacy tenant PII in default config', () => {
		const serialized = JSON.stringify({
			config: DEFAULT_STOREFRONT_CONFIG,
			paymentMethods: DEFAULT_PAYMENT_METHODS
		});
		expect(serialized).not.toContain('Coins on a Budget');
		expect(serialized).not.toContain('M. Bavey');
		expect(serialized).not.toContain('07591230232');
		expect(serialized).not.toContain('michaelbavey1805@gmail.com');
	});

	it('getStorefrontConfigPayload is a pure read with no write side-effects', () => {
		const db = getDb();

		// Snapshot updatedAt of existing row
		const before = db
			.select({ updatedAt: schema.storefrontConfig.updatedAt })
			.from(schema.storefrontConfig)
			.where(eq(schema.storefrontConfig.id, 1))
			.get();
		expect(before).toBeDefined();

		const payload = getStorefrontConfigPayload(db);
		expect(payload.branding.storeName).toBe(DEFAULT_STOREFRONT_CONFIG.branding.storeName);

		const after = db
			.select({ updatedAt: schema.storefrontConfig.updatedAt })
			.from(schema.storefrontConfig)
			.where(eq(schema.storefrontConfig.id, 1))
			.get();
		expect(after?.updatedAt).toBe(before?.updatedAt);

		// Delete row and verify getStorefrontConfigPayload does NOT insert a new row
		db.delete(schema.storefrontConfig).where(eq(schema.storefrontConfig.id, 1)).run();
		const fallbackPayload = getStorefrontConfigPayload(db);
		expect(fallbackPayload.branding.storeName).toBe(DEFAULT_STOREFRONT_CONFIG.branding.storeName);

		const rowAfterRead = db
			.select()
			.from(schema.storefrontConfig)
			.where(eq(schema.storefrontConfig.id, 1))
			.get();
		expect(rowAfterRead).toBeUndefined();
		expect(fallbackPayload.announcement).toBeNull();
	});

	it('getPublicStorefrontConfigPayload filters expired and disabled announcements on the server', () => {
		const db = getDb();
		db.update(schema.storefrontConfig)
			.set({
				announcementJson: JSON.stringify({
					enabled: true,
					message: 'Weekend flash sale',
					style: 'PROMO',
					linkLabel: 'View',
					linkUrl: '/terms',
					expiresAt: '2026-11-24'
				})
			})
			.where(eq(schema.storefrontConfig.id, 1))
			.run();

		// Still visible on the expiry date itself
		const activePublic = getPublicStorefrontConfigPayload(db, new Date('2026-11-24T23:59:59Z'));
		expect(activePublic.announcement?.message).toBe('Weekend flash sale');

		// Filtered out after the expiry date
		const expiredPublic = getPublicStorefrontConfigPayload(db, new Date('2026-11-25T00:00:00Z'));
		expect(expiredPublic.announcement).toBeNull();

		// Admin payload still returns the stored announcement
		const adminPayload = getStorefrontConfigPayload(db);
		expect(adminPayload.announcement?.message).toBe('Weekend flash sale');

		// Disabled announcement is filtered out from public payload
		db.update(schema.storefrontConfig)
			.set({
				announcementJson: JSON.stringify({
					enabled: false,
					message: 'Draft notice',
					style: 'INFO',
					expiresAt: '2026-12-31'
				})
			})
			.where(eq(schema.storefrontConfig.id, 1))
			.run();
		expect(getPublicStorefrontConfigPayload(db, new Date('2026-11-24T12:00:00Z')).announcement).toBeNull();
		expect(getStorefrontConfigPayload(db).announcement?.message).toBe('Draft notice');

		// Whitespace-only message is filtered out from public payload
		db.update(schema.storefrontConfig)
			.set({
				announcementJson: JSON.stringify({
					enabled: true,
					message: '   ',
					style: 'INFO'
				})
			})
			.where(eq(schema.storefrontConfig.id, 1))
			.run();
		expect(getPublicStorefrontConfigPayload(db, new Date('2026-11-24T12:00:00Z')).announcement).toBeNull();
	});

	it('sanitizePaymentMethodsForPublic hides Stripe in production and strips secrets', () => {
		const raw = {
			...DEFAULT_PAYMENT_METHODS,
			enableStripe: true,
			enablePaypal: true,
			enableInvoice: true,
			stripePublishableKey: 'pk_live_123',
			stripeSecretKey: 'sk_live_secret',
			paypalClientId: 'pp_client_123',
			paypalClientSecret: 'pp_secret'
		};

		const devPublic = sanitizePaymentMethodsForPublic(raw, 'development');
		expect(devPublic?.enableStripe).toBe(true);
		expect(devPublic?.stripePublishableKey).toBe('pk_live_123');
		expect(devPublic?.enablePaypal).toBe(true);
		expect('stripeSecretKey' in (devPublic ?? {})).toBe(false);
		expect('paypalClientSecret' in (devPublic ?? {})).toBe(false);

		const prodPublic = sanitizePaymentMethodsForPublic(raw, 'production');
		expect(prodPublic?.enableStripe).toBe(false);
		expect(prodPublic?.stripePublishableKey).toBeUndefined();
		expect(prodPublic?.enablePaypal).toBe(true);
		expect(prodPublic?.enableInvoice).toBe(true);
	});
});
