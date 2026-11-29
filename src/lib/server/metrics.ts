// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { statSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { getDb, getStorefrontConfigPayload } from './db';
import * as schema from './db/schema';
import { getEmailHealthStatus, type EmailHealthStatus } from './email';
import {
	clearCheckoutPresence,
	clearCollectorPresence,
	clearPresenceAndSearchMetrics,
	getActiveCheckoutPresenceCount,
	getActiveCollectorPresenceCount,
	getTopZeroResultSearches,
	isCollectorActive,
	recordCheckoutPresence,
	recordCollectorPresence,
	recordZeroResultSearch,
	type ZeroResultSearchEntry
} from './metricsPresence';
import {
	clearBackofficeHeartbeat,
	computeBackofficeSyncMetrics,
	readBackofficeHeartbeat,
	saveBackofficeHeartbeat,
	type BackofficeSyncMetrics,
	type BackofficeSyncState,
	type StoredBackofficeHeartbeat,
	type SyncEntityCounts
} from './metricsSync';
import { VaultStore } from './storage/VaultStore';
import { isTestEnvironment } from './utils/runtimeEnv';

export {
	clearBackofficeHeartbeat,
	clearCheckoutPresence,
	clearCollectorPresence,
	getTopZeroResultSearches,
	isCollectorActive,
	readBackofficeHeartbeat,
	recordCheckoutPresence,
	recordCollectorPresence,
	recordZeroResultSearch,
	saveBackofficeHeartbeat,
	type BackofficeSyncMetrics,
	type BackofficeSyncState,
	type StoredBackofficeHeartbeat,
	type SyncEntityCounts,
	type ZeroResultSearchEntry
};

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
	vaultBytes: number;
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

export interface StorefrontHealthMetrics {
	actionQueue: ActionQueueMetrics;
	shopFloor: ShopFloorMetrics;
	catalog: CatalogPulseMetrics;
	integrity: SystemIntegrityMetrics;
	topZeroSearches: ZeroResultSearchEntry[];
	cachedAt: string;
	backofficeSync: BackofficeSyncMetrics;
}

const SLOW_METRICS_TTL_MS = 5 * 60 * 1000; // 5 minutes

interface CachedSlowInspection {
	dbRef: unknown;
	signature: string;
	computedAtMs: number;
	cachedAtIso: string;
	listingsMissingImages: number;
	databaseBytes: number;
	queuedCount: number;
}

let cachedSlowInspection: CachedSlowInspection | null = null;

export function invalidateSlowMetricsCache(): void {
	cachedSlowInspection = null;
}

export function clearMetricsForTesting(): void {
	cachedSlowInspection = null;
	clearPresenceAndSearchMetrics();
}

function getDatabaseFileBytes(): number {
	const isTest = isTestEnvironment();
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
): { catalog: CatalogPulseMetrics; storage: StorageMetrics; cachedAtIso: string; queuedCount: number } {
	const statusAgg = db
		.select({
			activeCount: sql<number>`coalesce(sum(case when ${schema.listings.status} = 'ACTIVE' then 1 else 0 end), 0)`,
			reservedCount: sql<number>`coalesce(sum(case when ${schema.listings.status} = 'RESERVED' then 1 else 0 end), 0)`,
			soldCount: sql<number>`coalesce(sum(case when ${schema.listings.status} = 'SOLD' then 1 else 0 end), 0)`,
			endedCount: sql<number>`coalesce(sum(case when ${schema.listings.status} = 'ENDED' then 1 else 0 end), 0)`,
			queuedCount: sql<number>`coalesce(sum(case when ${schema.listings.status} = 'QUEUED' then 1 else 0 end), 0)`,
			totalListedCount: sql<number>`count(*)`,
			activeCatalogValue: sql<number>`coalesce(sum(case when ${schema.listings.status} = 'ACTIVE' then ${schema.listings.askingPrice} else 0 end), 0)`,
			primaryCurrency: sql<string | null>`max(${schema.listings.currency})`,
			maxUpdatedAt: sql<string | null>`max(${schema.listings.updatedAt})`
		})
		.from(schema.listings)
		.get();

	const imgAgg = db
		.select({
			imageCount: sql<number>`count(*)`,
			imageBytes: sql<number>`coalesce(sum(${schema.images.sizeBytes}), 0)`
		})
		.from(schema.images)
		.get();

	const activeCount = Number(statusAgg?.activeCount ?? 0);
	const queuedCount = Number(statusAgg?.queuedCount ?? 0);
	const imageCount = Number(imgAgg?.imageCount ?? 0);
	const imageBytes = Number(imgAgg?.imageBytes ?? 0);
	const signature = `${activeCount}:${queuedCount}:${statusAgg?.totalListedCount ?? 0}:${statusAgg?.maxUpdatedAt ?? ''}:${imageCount}`;

	const nowMs = Date.now();
	if (
		!forceRefresh &&
		cachedSlowInspection &&
		cachedSlowInspection.dbRef === db &&
		cachedSlowInspection.signature === signature &&
		nowMs - cachedSlowInspection.computedAtMs < SLOW_METRICS_TTL_MS
	) {
		const databaseBytes = cachedSlowInspection.databaseBytes;
		const vaultBytes = VaultStore.getTotalVaultBytes();
		const totalStorageBytes = imageBytes + databaseBytes + vaultBytes;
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
				vaultBytes,
				totalStorageBytes,
				totalStorageMb: Math.round((totalStorageBytes / (1024 * 1024)) * 100) / 100
			},
			cachedAtIso: cachedSlowInspection.cachedAtIso,
			queuedCount: cachedSlowInspection.queuedCount
		};
	}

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
	const vaultBytes = VaultStore.getTotalVaultBytes();
	const totalStorageBytes = imageBytes + databaseBytes + vaultBytes;
	const cachedAtIso = new Date(nowMs).toISOString();

	cachedSlowInspection = {
		dbRef: db,
		signature,
		computedAtMs: nowMs,
		cachedAtIso,
		listingsMissingImages,
		databaseBytes,
		queuedCount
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
			vaultBytes,
			totalStorageBytes,
			totalStorageMb: Math.round((totalStorageBytes / (1024 * 1024)) * 100) / 100
		},
		cachedAtIso,
		queuedCount
	};
}

export function getStorefrontHealthMetrics(
	db: BetterSQLite3Database<typeof schema> = getDb(),
	options?: { forceRefreshSlowMetrics?: boolean }
): StorefrontHealthMetrics {
	const nowIso = new Date().toISOString();
	const thirtyDaysAgoIso = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

	const orderAgg = db
		.select({
			readyToDispatch: sql<number>`coalesce(sum(case when ${schema.orders.status} = 'PAID' then 1 else 0 end), 0)`,
			awaitingPayment: sql<number>`coalesce(sum(case when ${schema.orders.status} = 'AWAITING_PAYMENT' then 1 else 0 end), 0)`,
			activeLocks: sql<number>`coalesce(sum(case when ${schema.orders.status} = 'CHECKOUT_LOCK' and (${schema.orders.expiresAt} is null or ${schema.orders.expiresAt} > ${nowIso}) then 1 else 0 end), 0)`,
			committedOrdersCount: sql<number>`coalesce(sum(case when ${schema.orders.status} != 'CHECKOUT_LOCK' then 1 else 0 end), 0)`,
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

	const eventAgg = db
		.select({
			unreadInquiries: sql<number>`coalesce(sum(case when ${schema.syncEvents.acknowledgedAt} is null and ${schema.syncEvents.type} = 'INQUIRY_RECEIVED' then 1 else 0 end), 0)`,
			unacknowledgedEvents: sql<number>`coalesce(sum(case when ${schema.syncEvents.acknowledgedAt} is null then 1 else 0 end), 0)`
		})
		.from(schema.syncEvents)
		.get();

	const customerAgg = db
		.select({
			pendingInvoiceRequests: sql<number>`coalesce(sum(case when ${schema.customers.invoiceRequested} = 1 and ${schema.customers.invoiceApproved} = 0 and ${schema.customers.status} = 'ACTIVE' then 1 else 0 end), 0)`,
			verifiedCollectors: sql<number>`coalesce(sum(case when ${schema.customers.emailVerified} = 1 and ${schema.customers.status} = 'ACTIVE' then 1 else 0 end), 0)`,
			totalCustomersCount: sql<number>`count(*)`,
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

	const slow = getCatalogAndStorageMetrics(db, options?.forceRefreshSlowMetrics);

	const emailHealth = getEmailHealthStatus();
	const emailStatus: 'ok' | 'unconfigured' | 'error' = emailHealth.lastError
		? 'error'
		: emailHealth.smtpConfigured || emailHealth.webhookConfigured || emailHealth.devPreviewEnabled
			? 'ok'
			: 'unconfigured';

	const storefrontConfig = getStorefrontConfigPayload(db);
	const pm = storefrontConfig.paymentMethods ?? {
		enableStripe: false,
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

	const backofficeSync = computeBackofficeSyncMetrics(db, {
		storefrontCounts: {
			activeListings: slow.catalog.activeCount,
			reservedListings: slow.catalog.reservedCount,
			soldListings: slow.catalog.soldCount,
			customersCount: Number(customerAgg?.totalCustomersCount ?? 0),
			ordersCount: Number(orderAgg?.committedOrdersCount ?? 0)
		},
		totalListedCount: slow.catalog.totalListedCount,
		queuedListingsCount: slow.queuedCount,
		unacknowledgedEvents
	});

	return {
		actionQueue,
		shopFloor,
		catalog: slow.catalog,
		integrity,
		topZeroSearches: getTopZeroResultSearches(10),
		cachedAt: slow.cachedAtIso,
		backofficeSync
	};
}
