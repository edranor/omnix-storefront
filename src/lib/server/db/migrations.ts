// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import type Database from 'better-sqlite3';

/**
 * Baseline DDL aligned with src/lib/server/db/schema.ts.
 * Used for fresh databases; existing databases are upgraded via versioned MIGRATIONS.
 */
const INIT_SQL = `
CREATE TABLE IF NOT EXISTS storefront_config (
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
	storefront_api_key_rotated_at TEXT,
	storefront_api_key_previous_encrypted TEXT,
	storefront_api_key_grace_until TEXT,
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

CREATE UNIQUE INDEX IF NOT EXISTS idx_listings_slug ON listings(slug);
CREATE INDEX IF NOT EXISTS idx_listings_sku ON listings(sku);
CREATE INDEX IF NOT EXISTS idx_listings_status_updated ON listings(status, updated_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_payment_ref_unique ON orders(payment_reference) WHERE payment_reference IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_orders_customer_id ON orders(customer_id);
CREATE INDEX IF NOT EXISTS idx_orders_status_expires ON orders(status, expires_at);
CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_inventory_item_id ON order_items(inventory_item_id);
CREATE INDEX IF NOT EXISTS idx_customer_addresses_customer_id ON customer_addresses(customer_id);
CREATE INDEX IF NOT EXISTS idx_customer_sessions_customer_id ON customer_sessions(customer_id);
CREATE INDEX IF NOT EXISTS idx_email_codes_email_purpose ON email_verification_codes(email, purpose);
CREATE INDEX IF NOT EXISTS idx_sync_events_ack_event_id ON sync_events(acknowledged_at, event_id);
`;

interface SchemaMigration {
	version: number;
	name: string;
	up: (sqlite: Database.Database) => void;
}

function ensureApiKeyRotationColumns(sqlite: Database.Database): void {
	const cols = sqlite.pragma('table_info(storefront_config)') as Array<{ name: string }>;
	const existing = new Set(cols.map((c) => c.name));
	if (!existing.has('storefront_api_key_rotated_at')) {
		sqlite.exec('ALTER TABLE storefront_config ADD COLUMN storefront_api_key_rotated_at TEXT');
	}
	if (!existing.has('storefront_api_key_previous_encrypted')) {
		sqlite.exec('ALTER TABLE storefront_config ADD COLUMN storefront_api_key_previous_encrypted TEXT');
	}
	if (!existing.has('storefront_api_key_grace_until')) {
		sqlite.exec('ALTER TABLE storefront_config ADD COLUMN storefront_api_key_grace_until TEXT');
	}
}

const MIGRATIONS: SchemaMigration[] = [
	{
		version: 1,
		name: 'baseline_schema',
		up: () => {
			// Baseline tables and indexes are created idempotently by INIT_SQL.
		}
	},
	{
		version: 2,
		name: 'api_key_rotation_grace_window',
		up: (sqlite) => {
			ensureApiKeyRotationColumns(sqlite);
		}
	},
	{
		version: 4,
		name: 'api_key_rotation_grace_window_post_squash',
		up: (sqlite) => {
			// Pre-squash databases (commit 37b8fd2) already had PRAGMA user_version = 3,
			// which caused migration v2 to be skipped. Re-apply idempotently at v4 so
			// both pre-squash and post-squash databases converge cleanly.
			ensureApiKeyRotationColumns(sqlite);
		}
	}
];

export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

/**
 * Ensures all tables and indexes exist and runs any pending versioned schema
 * migrations tracked via SQLite `PRAGMA user_version`.
 */
export function initializeDatabaseSchema(sqlite: Database.Database): void {
	sqlite.exec(INIT_SQL);

	const currentVersion = sqlite.pragma('user_version', { simple: true }) as number;
	for (const migration of MIGRATIONS) {
		if (migration.version > currentVersion) {
			const applyMigration = sqlite.transaction(() => {
				migration.up(sqlite);
				sqlite.pragma(`user_version = ${migration.version}`);
			});
			applyMigration();
		}
	}
}
