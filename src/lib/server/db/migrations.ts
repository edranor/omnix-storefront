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
`;

function hasColumn(sqlite: Database.Database, table: string, column: string): boolean {
	const cols = sqlite.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
	return cols.some((c) => c.name === column);
}

function addColumnIfMissing(
	sqlite: Database.Database,
	table: string,
	column: string,
	definition: string
): void {
	if (!hasColumn(sqlite, table, column)) {
		sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
	}
}

interface SchemaMigration {
	version: number;
	name: string;
	up: (sqlite: Database.Database) => void;
}

const MIGRATIONS: SchemaMigration[] = [
	{
		version: 1,
		name: 'align_legacy_columns_and_indexes_with_schema',
		up: (sqlite) => {
			addColumnIfMissing(sqlite, 'storefront_config', 'public_url', 'TEXT');
			addColumnIfMissing(sqlite, 'storefront_config', 'about_headline', 'TEXT');
			addColumnIfMissing(sqlite, 'storefront_config', 'about_markdown', 'TEXT');
			addColumnIfMissing(sqlite, 'storefront_config', 'price_bands_json', 'TEXT');
			addColumnIfMissing(sqlite, 'storefront_config', 'shipping_rates_json', 'TEXT');
			addColumnIfMissing(sqlite, 'storefront_config', 'payment_methods_json', 'TEXT');
			addColumnIfMissing(sqlite, 'storefront_config', 'smtp_config_json', 'TEXT');
			addColumnIfMissing(sqlite, 'storefront_config', 'email_templates_json', 'TEXT');
			addColumnIfMissing(sqlite, 'storefront_config', 'storefront_api_key_encrypted', 'TEXT');
			addColumnIfMissing(sqlite, 'storefront_config', 'pulse_api_key_encrypted', 'TEXT');
			addColumnIfMissing(sqlite, 'storefront_config', 'backoffice_sync_json', 'TEXT');

			addColumnIfMissing(sqlite, 'listings', 'slug', 'TEXT');
			addColumnIfMissing(sqlite, 'listings', 'sku', 'TEXT');
			sqlite.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_listings_slug ON listings(slug)');
			sqlite.exec('CREATE INDEX IF NOT EXISTS idx_listings_sku ON listings(sku)');

			addColumnIfMissing(sqlite, 'orders', 'tax_amount', 'REAL NOT NULL DEFAULT 0.0');
			addColumnIfMissing(sqlite, 'orders', 'tax_label', 'TEXT');
			addColumnIfMissing(sqlite, 'orders', 'tracking_carrier', 'TEXT');
			sqlite.exec(
				'CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_payment_ref_unique ON orders(payment_reference) WHERE payment_reference IS NOT NULL'
			);
		}
	},
	{
		version: 2,
		name: 'add_secondary_query_indexes',
		up: (sqlite) => {
			sqlite.exec('CREATE INDEX IF NOT EXISTS idx_listings_status_updated ON listings(status, updated_at)');
			sqlite.exec('CREATE INDEX IF NOT EXISTS idx_orders_customer_id ON orders(customer_id)');
			sqlite.exec('CREATE INDEX IF NOT EXISTS idx_orders_status_expires ON orders(status, expires_at)');
			sqlite.exec('CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items(order_id)');
			sqlite.exec('CREATE INDEX IF NOT EXISTS idx_order_items_inventory_item_id ON order_items(inventory_item_id)');
			sqlite.exec('CREATE INDEX IF NOT EXISTS idx_customer_addresses_customer_id ON customer_addresses(customer_id)');
			sqlite.exec('CREATE INDEX IF NOT EXISTS idx_customer_sessions_customer_id ON customer_sessions(customer_id)');
			sqlite.exec('CREATE INDEX IF NOT EXISTS idx_email_codes_email_purpose ON email_verification_codes(email, purpose)');
			sqlite.exec('CREATE INDEX IF NOT EXISTS idx_sync_events_ack_event_id ON sync_events(acknowledged_at, event_id)');
		}
	},
	{
		version: 3,
		name: 'add_storefront_announcement_column',
		up: (sqlite) => {
			addColumnIfMissing(sqlite, 'storefront_config', 'announcement_json', 'TEXT');
		}
	}
];

export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

/**
 * Ensures all tables exist and runs any pending versioned schema migrations
 * tracked via SQLite `PRAGMA user_version`.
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

	sqlite.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_listings_slug ON listings(slug)');
	sqlite.exec('CREATE INDEX IF NOT EXISTS idx_listings_sku ON listings(sku)');
	sqlite.exec(
		'CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_payment_ref_unique ON orders(payment_reference) WHERE payment_reference IS NOT NULL'
	);
}
