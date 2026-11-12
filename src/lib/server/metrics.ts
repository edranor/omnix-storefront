import { statSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { getDb, getStorefrontConfigPayload } from './db';
import * as schema from './db/schema';
import { getEmailHealthStatus, type EmailHealthStatus } from './email';

export interface ActionQueueMetrics {
	ordersReadyToDispatch: number;
	ordersAwaitingPayment: number;
	unreadInquiries: number;
	unacknowledgedEvents: number;
	pendingInvoiceRequests: number;
	totalActionRequired: number;
}

export interface ShopFloorMetrics {
	activeCheckoutLocks: number;
	activeCollectorSessions: number;
	verifiedCollectors: number;
	soldLast30Days: number;
	soldOrdersLast30Days: number;
	soldItemsLast30Days: number;
	soldRevenueLast30Days: number;
	abandonedCheckoutLocks: number;
}

export interface CatalogPulseMetrics {
	activeCount: number;
	reservedCount: number;
	soldCount: number;
	endedCount: number;
	totalListedCount: number;
	activeCatalogValue: number;
	currency: string;
	listingsMissingImages: number;
}

export interface StorageMetrics {
	imageCount: number;
	imageBytes: number;
	databaseBytes: number;
	totalStorageBytes: number;
	totalStorageMb: number;
}

export interface SystemIntegrityMetrics {
	overallStatus: 'ok' | 'degraded';
	email: EmailHealthStatus & {
		status: 'ok' | 'unconfigured' | 'error';
	};
	payments: {
		stripeEnabled: boolean;
		paypalEnabled: boolean;
		invoiceEnabled: boolean;
		anyMethodEnabled: boolean;
	};
	listingsMissingImages: number;
	storage: StorageMetrics;
}

export interface ZeroResultSearchEntry {
	query: string;
	count: number;
	lastSearchedAt: string;
}

export interface StorefrontHealthMetrics {
	actionQueue: ActionQueueMetrics;
	shopFloor: ShopFloorMetrics;
	catalog: CatalogPulseMetrics;
	integrity: SystemIntegrityMetrics;
	topZeroSearches: ZeroResultSearchEntry[];
	cachedAt: string;
}

const SLOW_METRICS_TTL_MS = 5 * 60 * 1000; // 5 minutes
const CHECKOUT_PRESENCE_TTL_MS = 2 * 60 * 1000; // 2 minutes heartbeat TTL
const COLLECTOR_PRESENCE_TTL_MS = 2 * 60 * 1000; // 2 minutes heartbeat TTL
const MAX_ZERO_SEARCH_TERMS = 100;

interface CachedSlowInspection {
	dbRef: unknown;
	signature: string;
	computedAtMs: number;
	cachedAtIso: string;
	listingsMissingImages: number;
	databaseBytes: number;
}

let cachedSlowInspection: CachedSlowInspection | null = null;
const zeroResultSearches = new Map<string, { count: number; lastSearchedAt: string }>();
const activeCheckoutPresences = new Map<string, { itemCount: number; expiresAtMs: number }>();
const activeCollectorPresences = new Map<string, Map<string, number>>();

function hasUnexpiredTab(tabs: Map<string, number> | undefined, now: number): boolean {
	if (!tabs) return false;
	for (const [tabId, exp] of tabs.entries()) {
		if (exp <= now) {
			tabs.delete(tabId);
		}
	}
	return tabs.size > 0;
}

export function isCollectorActive(customerId: string): boolean {
	const key = customerId.trim();
	if (!key) return false;
	const now = Date.now();
	const tabs = activeCollectorPresences.get(key);
	const active = hasUnexpiredTab(tabs, now);
	if (!active && tabs) {
		activeCollectorPresences.delete(key);
	}
	return active;
}

export function recordCollectorPresence(
	customerId: string,
	tabId = 'default',
	ttlMs = COLLECTOR_PRESENCE_TTL_MS
): boolean {
	const key = customerId.trim();
	if (!key) return false;
	const now = Date.now();
	let tabs = activeCollectorPresences.get(key);
	const wasActive = hasUnexpiredTab(tabs, now);
	if (!tabs) {
		tabs = new Map<string, number>();
		activeCollectorPresences.set(key, tabs);
	}
	tabs.set(tabId, now + ttlMs);
	if (tabId !== 'ssr') {
		tabs.delete('ssr');
	}
	return !wasActive;
}

export function clearCollectorPresence(customerId: string, tabId?: string): boolean {
	const key = customerId.trim();
	if (!key) return false;
	const now = Date.now();
	const tabs = activeCollectorPresences.get(key);
	if (!hasUnexpiredTab(tabs, now) || !tabs) {
		activeCollectorPresences.delete(key);
		return false;
	}
	if (!tabId) {
		activeCollectorPresences.delete(key);
		return true;
	}
	tabs.delete(tabId);
	if (tabs.size === 0) {
		activeCollectorPresences.delete(key);
		return true;
	}
	return false;
}

function getActiveCollectorPresenceCount(): number {
	const now = Date.now();
	for (const [key, tabs] of activeCollectorPresences.entries()) {
		if (!hasUnexpiredTab(tabs, now)) {
			activeCollectorPresences.delete(key);
		}
	}
	return activeCollectorPresences.size;
}

export function recordCheckoutPresence(visitorId: string, itemCount: number): void {
	const key = visitorId.trim();
	if (!key) return;
	if (itemCount <= 0) {
		activeCheckoutPresences.delete(key);
		return;
	}
	activeCheckoutPresences.set(key, {
		itemCount,
		expiresAtMs: Date.now() + CHECKOUT_PRESENCE_TTL_MS
	});
}

export function clearCheckoutPresence(visitorId: string): void {
	const key = visitorId.trim();
	if (!key) return;
	activeCheckoutPresences.delete(key);
}

function getActiveCheckoutPresenceCount(): number {
	const now = Date.now();
	for (const [key, val] of activeCheckoutPresences.entries()) {
		if (val.expiresAtMs <= now) {
			activeCheckoutPresences.delete(key);
		}
	}
	return activeCheckoutPresences.size;
}

export function invalidateSlowMetricsCache(): void {
	cachedSlowInspection = null;
}

export function clearMetricsForTesting(): void {
	cachedSlowInspection = null;
	zeroResultSearches.clear();
	activeCheckoutPresences.clear();
	activeCollectorPresences.clear();
}

export function recordZeroResultSearch(rawQuery: string): void {
	const cleaned = rawQuery.trim().toLowerCase().replace(/\s+/g, ' ');
	if (cleaned.length < 2 || cleaned.length > 80) {
		return;
	}

	const now = new Date().toISOString();
	const existing = zeroResultSearches.get(cleaned);
	if (existing) {
		existing.count += 1;
		existing.lastSearchedAt = now;
		return;
	}

	if (zeroResultSearches.size >= MAX_ZERO_SEARCH_TERMS) {
		// Evict oldest / lowest-count entry
		let oldestKey: string | null = null;
		let oldestTime = '';
		for (const [k, v] of zeroResultSearches.entries()) {
			if (!oldestKey || v.lastSearchedAt < oldestTime) {
				oldestKey = k;
				oldestTime = v.lastSearchedAt;
			}
		}
		if (oldestKey) {
			zeroResultSearches.delete(oldestKey);
		}
	}

	zeroResultSearches.set(cleaned, { count: 1, lastSearchedAt: now });
}

export function getTopZeroResultSearches(limit = 10): ZeroResultSearchEntry[] {
	return Array.from(zeroResultSearches.entries())
		.map(([query, data]) => ({
			query,
			count: data.count,
			lastSearchedAt: data.lastSearchedAt
		}))
		.sort((a, b) => {
			if (b.count !== a.count) return b.count - a.count;
			return b.lastSearchedAt.localeCompare(a.lastSearchedAt);
		})
		.slice(0, limit);
}

function getDatabaseFileBytes(): number {
	const isTest = process.env.NODE_ENV === 'test' || process.env.VITEST === 'true';
	const dbPath = isTest ? ':memory:' : process.env.DATABASE_URL || './data/omnix-storefront.db';
	if (dbPath === ':memory:') return 0;

	let total = 0;
	for (const suffix of ['', '-wal', '-shm']) {
		try {
			const st = statSync(`${dbPath}${suffix}`);
			if (st.isFile()) {
				total += st.size;
			}
		} catch {
			// Ignore if WAL/SHM or file doesn't exist
		}
	}
	return total;
}

function getCatalogAndStorageMetrics(
	db: BetterSQLite3Database<typeof schema>,
	forceRefresh = false
): { catalog: CatalogPulseMetrics; storage: StorageMetrics; cachedAtIso: string } {
	// 1. Fast single-row SQLite aggregate for listing counts & catalog value (<0.2ms)
	const statusAgg = db
		.select({
			activeCount: sql<number>`coalesce(sum(case when ${schema.listings.status} = 'ACTIVE' then 1 else 0 end), 0)`,
			reservedCount: sql<number>`coalesce(sum(case when ${schema.listings.status} = 'RESERVED' then 1 else 0 end), 0)`,
			soldCount: sql<number>`coalesce(sum(case when ${schema.listings.status} = 'SOLD' then 1 else 0 end), 0)`,
			endedCount: sql<number>`coalesce(sum(case when ${schema.listings.status} = 'ENDED' then 1 else 0 end), 0)`,
			totalListedCount: sql<number>`count(*)`,
			activeCatalogValue: sql<number>`coalesce(sum(case when ${schema.listings.status} = 'ACTIVE' then ${schema.listings.askingPrice} else 0 end), 0)`,
			primaryCurrency: sql<string | null>`max(${schema.listings.currency})`,
			maxUpdatedAt: sql<string | null>`max(${schema.listings.updatedAt})`
		})
		.from(schema.listings)
		.get();

	// 2. Fast single-row SQLite aggregate for image count & total bytes (<0.1ms)
	const imgAgg = db
		.select({
			imageCount: sql<number>`count(*)`,
			imageBytes: sql<number>`coalesce(sum(${schema.images.sizeBytes}), 0)`
		})
		.from(schema.images)
		.get();

	const activeCount = Number(statusAgg?.activeCount ?? 0);
	const imageCount = Number(imgAgg?.imageCount ?? 0);
	const imageBytes = Number(imgAgg?.imageBytes ?? 0);
	const signature = `${activeCount}:${statusAgg?.totalListedCount ?? 0}:${statusAgg?.maxUpdatedAt ?? ''}:${imageCount}`;

	const nowMs = Date.now();
	if (
		!forceRefresh &&
		cachedSlowInspection &&
		cachedSlowInspection.dbRef === db &&
		cachedSlowInspection.signature === signature &&
		nowMs - cachedSlowInspection.computedAtMs < SLOW_METRICS_TTL_MS
	) {
		const databaseBytes = cachedSlowInspection.databaseBytes;
		const totalStorageBytes = imageBytes + databaseBytes;
		return {
			catalog: {
				activeCount,
				reservedCount: Number(statusAgg?.reservedCount ?? 0),
				soldCount: Number(statusAgg?.soldCount ?? 0),
				endedCount: Number(statusAgg?.endedCount ?? 0),
				totalListedCount: Number(statusAgg?.totalListedCount ?? 0),
				activeCatalogValue: Math.round(Number(statusAgg?.activeCatalogValue ?? 0) * 100) / 100,
				currency: statusAgg?.primaryCurrency || 'GBP',
				listingsMissingImages: cachedSlowInspection.listingsMissingImages
			},
			storage: {
				imageCount,
				imageBytes,
				databaseBytes,
				totalStorageBytes,
				totalStorageMb: Math.round((totalStorageBytes / (1024 * 1024)) * 100) / 100
			},
			cachedAtIso: cachedSlowInspection.cachedAtIso
		};
	}

	// 3. Deeper inspection: check ACTIVE listings for missing images & stat SQLite files (cached for 5 mins)
	const existingImageHashes = new Set(
		db
			.select({ hash: schema.images.sha256Hash })
			.from(schema.images)
			.all()
			.map((r) => r.hash.toLowerCase())
	);

	const activeItemJsons = db
		.select({ itemJson: schema.listings.itemJson })
		.from(schema.listings)
		.where(sql`${schema.listings.status} = 'ACTIVE'`)
		.all();

	let listingsMissingImages = 0;
	for (const row of activeItemJsons) {
		try {
			const parsed = JSON.parse(row.itemJson) as {
				imageHashes?: Array<{ hash?: string }>;
			};
			const hashes = Array.isArray(parsed.imageHashes)
				? parsed.imageHashes.map((img) => img?.hash?.trim().toLowerCase()).filter(Boolean)
				: [];
			if (hashes.length === 0) {
				listingsMissingImages += 1;
			} else if (existingImageHashes.size > 0 && !existingImageHashes.has(hashes[0]!)) {
				listingsMissingImages += 1;
			}
		} catch {
			listingsMissingImages += 1;
		}
	}

	const databaseBytes = getDatabaseFileBytes();
	const totalStorageBytes = imageBytes + databaseBytes;
	const cachedAtIso = new Date(nowMs).toISOString();

	cachedSlowInspection = {
		dbRef: db,
		signature,
		computedAtMs: nowMs,
		cachedAtIso,
		listingsMissingImages,
		databaseBytes
	};

	return {
		catalog: {
			activeCount,
			reservedCount: Number(statusAgg?.reservedCount ?? 0),
			soldCount: Number(statusAgg?.soldCount ?? 0),
			endedCount: Number(statusAgg?.endedCount ?? 0),
			totalListedCount: Number(statusAgg?.totalListedCount ?? 0),
			activeCatalogValue: Math.round(Number(statusAgg?.activeCatalogValue ?? 0) * 100) / 100,
			currency: statusAgg?.primaryCurrency || 'GBP',
			listingsMissingImages
		},
		storage: {
			imageCount,
			imageBytes,
			databaseBytes,
			totalStorageBytes,
			totalStorageMb: Math.round((totalStorageBytes / (1024 * 1024)) * 100) / 100
		},
		cachedAtIso
	};
}

export function getStorefrontHealthMetrics(
	db: BetterSQLite3Database<typeof schema> = getDb(),
	options?: { forceRefreshSlowMetrics?: boolean }
): StorefrontHealthMetrics {
	const nowIso = new Date().toISOString();
	const thirtyDaysAgoIso = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

	// 1. Fast Action Queue & Order/Lock Metrics (single aggregate pass over orders)
	const orderAgg = db
		.select({
			readyToDispatch: sql<number>`coalesce(sum(case when ${schema.orders.status} = 'PAID' then 1 else 0 end), 0)`,
			awaitingPayment: sql<number>`coalesce(sum(case when ${schema.orders.status} = 'AWAITING_PAYMENT' then 1 else 0 end), 0)`,
			activeLocks: sql<number>`coalesce(sum(case when ${schema.orders.status} = 'CHECKOUT_LOCK' and (${schema.orders.expiresAt} is null or ${schema.orders.expiresAt} > ${nowIso}) then 1 else 0 end), 0)`,
			soldLast30Days: sql<number>`coalesce(sum(case when ${schema.orders.status} in ('PAID', 'DISPATCHED') and ${schema.orders.createdAt} >= ${thirtyDaysAgoIso} then 1 else 0 end), 0)`,
			soldRevenueLast30Days: sql<number>`coalesce(sum(case when ${schema.orders.status} in ('PAID', 'DISPATCHED') and ${schema.orders.createdAt} >= ${thirtyDaysAgoIso} then ${schema.orders.totalAmount} else 0 end), 0)`
		})
		.from(schema.orders)
		.get();

	const orderItemAgg = db
		.select({
			soldItemsLast30Days: sql<number>`coalesce(count(${schema.orderItems.id}), 0)`
		})
		.from(schema.orderItems)
		.innerJoin(schema.orders, sql`${schema.orderItems.orderId} = ${schema.orders.id}`)
		.where(sql`${schema.orders.status} in ('PAID', 'DISPATCHED') and ${schema.orders.createdAt} >= ${thirtyDaysAgoIso}`)
		.get();

	// 2. Fast Sync Events / Inquiry Metrics
	const eventAgg = db
		.select({
			unreadInquiries: sql<number>`coalesce(sum(case when ${schema.syncEvents.acknowledgedAt} is null and ${schema.syncEvents.type} = 'INQUIRY_RECEIVED' then 1 else 0 end), 0)`,
			unacknowledgedEvents: sql<number>`coalesce(sum(case when ${schema.syncEvents.acknowledgedAt} is null then 1 else 0 end), 0)`
		})
		.from(schema.syncEvents)
		.get();

	// 3. Fast Customer Metrics
	const customerAgg = db
		.select({
			pendingInvoiceRequests: sql<number>`coalesce(sum(case when ${schema.customers.invoiceRequested} = 1 and ${schema.customers.invoiceApproved} = 0 and ${schema.customers.status} = 'ACTIVE' then 1 else 0 end), 0)`,
			verifiedCollectors: sql<number>`coalesce(sum(case when ${schema.customers.emailVerified} = 1 and ${schema.customers.status} = 'ACTIVE' then 1 else 0 end), 0)`,
			abandonedCheckoutLocks: sql<number>`coalesce(sum(${schema.customers.abandonedLocksCount}), 0)`
		})
		.from(schema.customers)
		.get();

	const ordersReadyToDispatch = Number(orderAgg?.readyToDispatch ?? 0);
	const ordersAwaitingPayment = Number(orderAgg?.awaitingPayment ?? 0);
	const unreadInquiries = Number(eventAgg?.unreadInquiries ?? 0);
	const unacknowledgedEvents = Number(eventAgg?.unacknowledgedEvents ?? 0);
	const pendingInvoiceRequests = Number(customerAgg?.pendingInvoiceRequests ?? 0);

	const actionQueue: ActionQueueMetrics = {
		ordersReadyToDispatch,
		ordersAwaitingPayment,
		unreadInquiries,
		unacknowledgedEvents,
		pendingInvoiceRequests,
		totalActionRequired: ordersReadyToDispatch + unreadInquiries + pendingInvoiceRequests
	};

	const dbActiveLocks = Number(orderAgg?.activeLocks ?? 0);
	const presenceCount = getActiveCheckoutPresenceCount();
	const activeCollectorsCount = getActiveCollectorPresenceCount();

	const soldOrders = Number(orderAgg?.soldLast30Days ?? 0);
	const soldItems = Number(orderItemAgg?.soldItemsLast30Days ?? 0);
	const soldRevenue = Math.round(Number(orderAgg?.soldRevenueLast30Days ?? 0) * 100) / 100;

	const shopFloor: ShopFloorMetrics = {
		activeCheckoutLocks: Math.max(dbActiveLocks, presenceCount),
		activeCollectorSessions: activeCollectorsCount,
		verifiedCollectors: Number(customerAgg?.verifiedCollectors ?? 0),
		soldLast30Days: soldOrders,
		soldOrdersLast30Days: soldOrders,
		soldItemsLast30Days: soldItems,
		soldRevenueLast30Days: soldRevenue,
		abandonedCheckoutLocks: Number(customerAgg?.abandonedCheckoutLocks ?? 0)
	};

	// 4. Slow / 5-min Cached Catalog & Storage Metrics
	const slow = getCatalogAndStorageMetrics(db, options?.forceRefreshSlowMetrics);

	// 5. System Integrity Checks
	const emailHealth = getEmailHealthStatus();
	const emailStatus: 'ok' | 'unconfigured' | 'error' = emailHealth.lastError
		? 'error'
		: emailHealth.smtpConfigured || emailHealth.webhookConfigured || emailHealth.devPreviewEnabled
			? 'ok'
			: 'unconfigured';

	const storefrontConfig = getStorefrontConfigPayload(db);
	const pm = storefrontConfig.paymentMethods ?? {
		enableStripe: true,
		enablePaypal: true,
		enableInvoice: true
	};
	const anyMethodEnabled = Boolean(pm.enableStripe || pm.enablePaypal || pm.enableInvoice);

	const overallStatus: 'ok' | 'degraded' =
		emailStatus === 'error' || !anyMethodEnabled ? 'degraded' : 'ok';

	const integrity: SystemIntegrityMetrics = {
		overallStatus,
		email: {
			...emailHealth,
			status: emailStatus
		},
		payments: {
			stripeEnabled: Boolean(pm.enableStripe),
			paypalEnabled: Boolean(pm.enablePaypal),
			invoiceEnabled: Boolean(pm.enableInvoice),
			anyMethodEnabled
		},
		listingsMissingImages: slow.catalog.listingsMissingImages,
		storage: slow.storage
	};

	return {
		actionQueue,
		shopFloor,
		catalog: slow.catalog,
		integrity,
		topZeroSearches: getTopZeroResultSearches(10),
		cachedAt: slow.cachedAtIso
	};
}
