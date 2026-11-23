import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import {
	DEFAULT_PAYMENT_METHODS,
	DEFAULT_STOREFRONT_CONFIG,
	getDb,
	getStorefrontConfigPayload,
	initializeDatabaseSchema,
	LATEST_SCHEMA_VERSION,
	resetDbForTesting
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
		expect(version).toBeGreaterThanOrEqual(1);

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
				'storefront_api_key_encrypted',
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

	it('migrates a legacy SQLite database (user_version = 0) up to LATEST_SCHEMA_VERSION', () => {
		const sqlite = new Database(':memory:');
		// Simulate an older schema missing newer columns and indexes
		sqlite.exec(`
			CREATE TABLE storefront_config (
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
				updated_at TEXT NOT NULL
			);
			CREATE TABLE listings (
				id TEXT PRIMARY KEY,
				inventory_item_id TEXT NOT NULL UNIQUE,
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
			CREATE TABLE orders (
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
		`);

		expect(sqlite.pragma('user_version', { simple: true })).toBe(0);

		initializeDatabaseSchema(sqlite);

		expect(sqlite.pragma('user_version', { simple: true })).toBe(LATEST_SCHEMA_VERSION);
		expect(getTableColumns(sqlite, 'storefront_config')).toEqual(
			expect.arrayContaining([
				'public_url',
				'about_headline',
				'price_bands_json',
				'shipping_rates_json',
				'payment_methods_json',
				'smtp_config_json',
				'backoffice_sync_json'
			])
		);
		expect(getTableColumns(sqlite, 'listings')).toEqual(expect.arrayContaining(['slug', 'sku']));
		expect(getTableColumns(sqlite, 'orders')).toEqual(
			expect.arrayContaining(['tax_amount', 'tax_label', 'tracking_carrier'])
		);

		// Calling again should be idempotent
		initializeDatabaseSchema(sqlite);
		expect(sqlite.pragma('user_version', { simple: true })).toBe(LATEST_SCHEMA_VERSION);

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
	});
});
