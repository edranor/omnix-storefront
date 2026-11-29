// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { eq, sql } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { ensureDefaultStorefrontConfig, getDb } from './db';
import * as schema from './db/schema';

export type BackofficeSyncState =
	| 'never_synced'
	| 'in_sync'
	| 'pending_sync'
	| 'offline'
	| 'drift_detected'
	| 'sync_error';

export interface SyncEntityCounts {
	activeListings: number;
	reservedListings: number;
	soldListings: number;
	customersCount: number;
	ordersCount: number;
}

export interface StoredBackofficeHeartbeat {
	lastSyncedAt: string;
	pollIntervalSeconds: number;
	daemonActive: boolean;
	syncStatus: 'ok' | 'error';
	lastSummary: string | null;
	lastError: string | null;
	cmsDirty: boolean;
	activeListings: number;
	reservedListings: number;
	soldListings: number;
	customersCount: number;
	ordersCount: number;
	lastBackupAt: string | null;
	localBackupStatus?: string | null;
	offPcBackupStatus?: string | null;
	lastOffPcBackupAt?: string | null;
	backupEncrypted?: boolean | null;
}

export interface BackofficeSyncMetrics {
	status: BackofficeSyncState;
	daemonOnline: boolean;
	daemonEnabled: boolean;
	lastSyncedAt: string | null;
	ageSeconds: number | null;
	pollIntervalSeconds: number;
	lastSummary: string | null;
	lastError: string | null;
	unacknowledgedEvents: number;
	unpulledOrdersCount: number;
	unpulledCustomersCount: number;
	queuedListingsCount: number;
	cmsDirty: boolean;
	parityOk: boolean;
	driftSummary: string | null;
	storefrontCounts: SyncEntityCounts;
	backofficeCounts: SyncEntityCounts | null;
	lastBackupAt: string | null;
	lastBackupAgeSeconds: number | null;
	localBackupStatus: string | null;
	offPcBackupStatus: string | null;
	lastOffPcBackupAt: string | null;
	lastOffPcBackupAgeSeconds: number | null;
	backupEncrypted: boolean | null;
}

function cleanOptionalString(val: unknown): string | null {
	return typeof val === 'string' && val.trim() ? val.trim() : null;
}

function clampPollInterval(val: unknown): number {
	return Math.min(3600, Math.max(5, Math.round(Number(val) || 15)));
}

function toNonNegativeInt(val: unknown): number {
	return Math.max(0, Math.trunc(Number(val) || 0));
}

export function saveBackofficeHeartbeat(
	db: BetterSQLite3Database<typeof schema>,
	input: Omit<StoredBackofficeHeartbeat, 'lastSyncedAt'>,
	receivedAtIso = new Date().toISOString()
): StoredBackofficeHeartbeat {
	ensureDefaultStorefrontConfig(db);
	const record: StoredBackofficeHeartbeat = {
		lastSyncedAt: receivedAtIso,
		pollIntervalSeconds: clampPollInterval(input.pollIntervalSeconds),
		daemonActive: Boolean(input.daemonActive),
		syncStatus: input.syncStatus === 'error' ? 'error' : 'ok',
		lastSummary: cleanOptionalString(input.lastSummary),
		lastError: cleanOptionalString(input.lastError),
		cmsDirty: Boolean(input.cmsDirty),
		activeListings: toNonNegativeInt(input.activeListings),
		reservedListings: toNonNegativeInt(input.reservedListings),
		soldListings: toNonNegativeInt(input.soldListings),
		customersCount: toNonNegativeInt(input.customersCount),
		ordersCount: toNonNegativeInt(input.ordersCount),
		lastBackupAt: cleanOptionalString(input.lastBackupAt),
		localBackupStatus: cleanOptionalString(input.localBackupStatus),
		offPcBackupStatus: cleanOptionalString(input.offPcBackupStatus),
		lastOffPcBackupAt: cleanOptionalString(input.lastOffPcBackupAt),
		backupEncrypted: typeof input.backupEncrypted === 'boolean' ? input.backupEncrypted : null
	};
	db.update(schema.storefrontConfig)
		.set({ backofficeSyncJson: JSON.stringify(record) })
		.where(eq(schema.storefrontConfig.id, 1))
		.run();
	return record;
}

export function readBackofficeHeartbeat(
	db: BetterSQLite3Database<typeof schema>
): StoredBackofficeHeartbeat | null {
	const row = db
		.select({ backofficeSyncJson: schema.storefrontConfig.backofficeSyncJson })
		.from(schema.storefrontConfig)
		.where(eq(schema.storefrontConfig.id, 1))
		.get();
	if (!row?.backofficeSyncJson) return null;
	try {
		const parsed = JSON.parse(row.backofficeSyncJson) as Partial<StoredBackofficeHeartbeat>;
		if (!parsed || typeof parsed.lastSyncedAt !== 'string' || !parsed.lastSyncedAt.trim()) {
			return null;
		}
		return {
			lastSyncedAt: parsed.lastSyncedAt,
			pollIntervalSeconds: clampPollInterval(parsed.pollIntervalSeconds ?? 15),
			daemonActive: Boolean(parsed.daemonActive),
			syncStatus: parsed.syncStatus === 'error' ? 'error' : 'ok',
			lastSummary: cleanOptionalString(parsed.lastSummary),
			lastError: cleanOptionalString(parsed.lastError),
			cmsDirty: Boolean(parsed.cmsDirty),
			activeListings: toNonNegativeInt(parsed.activeListings),
			reservedListings: toNonNegativeInt(parsed.reservedListings),
			soldListings: toNonNegativeInt(parsed.soldListings),
			customersCount: toNonNegativeInt(parsed.customersCount),
			ordersCount: toNonNegativeInt(parsed.ordersCount),
			lastBackupAt: cleanOptionalString(parsed.lastBackupAt),
			localBackupStatus: cleanOptionalString(parsed.localBackupStatus),
			offPcBackupStatus: cleanOptionalString(parsed.offPcBackupStatus),
			lastOffPcBackupAt: cleanOptionalString(parsed.lastOffPcBackupAt),
			backupEncrypted: typeof parsed.backupEncrypted === 'boolean' ? parsed.backupEncrypted : null
		};
	} catch {
		return null;
	}
}

export function clearBackofficeHeartbeat(db: BetterSQLite3Database<typeof schema> = getDb()): void {
	db.update(schema.storefrontConfig)
		.set({ backofficeSyncJson: null })
		.where(eq(schema.storefrontConfig.id, 1))
		.run();
}

function buildParityMismatches(sf: SyncEntityCounts, bo: SyncEntityCounts): string[] {
	const checks: Array<[string, number, number]> = [
		['Active listings', sf.activeListings, bo.activeListings],
		['Reserved listings', sf.reservedListings, bo.reservedListings],
		['Sold listings', sf.soldListings, bo.soldListings],
		['Customers', sf.customersCount, bo.customersCount],
		['Orders', sf.ordersCount, bo.ordersCount]
	];
	return checks
		.filter(([, a, b]) => a !== b)
		.map(([label, a, b]) => `${label}: SF ${a} vs BO ${b}`);
}

export function computeBackofficeSyncMetrics(
	db: BetterSQLite3Database<typeof schema>,
	params: {
		storefrontCounts: SyncEntityCounts;
		totalListedCount: number;
		queuedListingsCount: number;
		unacknowledgedEvents: number;
	}
): BackofficeSyncMetrics {
	const { storefrontCounts, totalListedCount, queuedListingsCount, unacknowledgedEvents } = params;
	const stored = readBackofficeHeartbeat(db);
	if (!stored) {
		return {
			status: 'never_synced',
			daemonOnline: false,
			daemonEnabled: false,
			lastSyncedAt: null,
			ageSeconds: null,
			pollIntervalSeconds: 15,
			lastSummary: null,
			lastError: null,
			unacknowledgedEvents,
			unpulledOrdersCount: storefrontCounts.ordersCount,
			unpulledCustomersCount: storefrontCounts.customersCount,
			queuedListingsCount,
			cmsDirty: false,
			parityOk: totalListedCount === 0 && storefrontCounts.ordersCount === 0 && storefrontCounts.customersCount === 0,
			driftSummary: null,
			storefrontCounts,
			backofficeCounts: null,
			lastBackupAt: null,
			lastBackupAgeSeconds: null,
			localBackupStatus: null,
			offPcBackupStatus: null,
			lastOffPcBackupAt: null,
			lastOffPcBackupAgeSeconds: null,
			backupEncrypted: null
		};
	}

	const nowMs = Date.now();
	const syncedMs = Date.parse(stored.lastSyncedAt);
	const ageSeconds = Number.isFinite(syncedMs) ? Math.max(0, Math.floor((nowMs - syncedMs) / 1000)) : null;
	const pollIntervalSeconds = clampPollInterval(stored.pollIntervalSeconds);
	const staleThresholdSeconds = Math.max(45, Math.round(pollIntervalSeconds * 2.5) + 15);
	const isStale = ageSeconds === null || ageSeconds > staleThresholdSeconds;

	const unpulledOrdersRow = db
		.select({ cnt: sql<number>`coalesce(count(*), 0)` })
		.from(schema.orders)
		.where(sql`${schema.orders.status} != 'CHECKOUT_LOCK' and ${schema.orders.updatedAt} > ${stored.lastSyncedAt}`)
		.get();
	const unpulledCustomersRow = db
		.select({ cnt: sql<number>`coalesce(count(*), 0)` })
		.from(schema.customers)
		.where(sql`${schema.customers.updatedAt} > ${stored.lastSyncedAt}`)
		.get();

	const unpulledOrdersCount = Number(unpulledOrdersRow?.cnt ?? 0);
	const unpulledCustomersCount = Number(unpulledCustomersRow?.cnt ?? 0);
	const hasPendingEdgeActivity =
		unacknowledgedEvents > 0 ||
		unpulledOrdersCount > 0 ||
		unpulledCustomersCount > 0 ||
		queuedListingsCount > 0 ||
		Boolean(stored.cmsDirty);

	const backofficeCounts: SyncEntityCounts = {
		activeListings: stored.activeListings,
		reservedListings: stored.reservedListings,
		soldListings: stored.soldListings,
		customersCount: stored.customersCount,
		ordersCount: stored.ordersCount
	};
	const mismatches = buildParityMismatches(storefrontCounts, backofficeCounts);
	const countsExactMatch = mismatches.length === 0;
	const parityOk = countsExactMatch || hasPendingEdgeActivity;
	const driftSummary = !parityOk ? mismatches.join('; ') : null;

	const status: BackofficeSyncState = isStale
		? 'offline'
		: stored.syncStatus === 'error'
			? 'sync_error'
			: !parityOk
				? 'drift_detected'
				: hasPendingEdgeActivity
					? 'pending_sync'
					: 'in_sync';

	const backupMs = stored.lastBackupAt ? Date.parse(stored.lastBackupAt) : NaN;
	const lastBackupAgeSeconds = Number.isFinite(backupMs) ? Math.max(0, Math.floor((nowMs - backupMs) / 1000)) : null;
	const offPcMs = stored.lastOffPcBackupAt ? Date.parse(stored.lastOffPcBackupAt) : NaN;
	const lastOffPcBackupAgeSeconds = Number.isFinite(offPcMs) ? Math.max(0, Math.floor((nowMs - offPcMs) / 1000)) : null;

	return {
		status,
		daemonOnline: !isStale,
		daemonEnabled: stored.daemonActive,
		lastSyncedAt: stored.lastSyncedAt,
		ageSeconds,
		pollIntervalSeconds,
		lastSummary: stored.lastSummary,
		lastError: stored.lastError,
		unacknowledgedEvents,
		unpulledOrdersCount,
		unpulledCustomersCount,
		queuedListingsCount,
		cmsDirty: stored.cmsDirty,
		parityOk,
		driftSummary,
		storefrontCounts,
		backofficeCounts,
		lastBackupAt: stored.lastBackupAt,
		lastBackupAgeSeconds,
		localBackupStatus: stored.localBackupStatus ?? null,
		offPcBackupStatus: stored.offPcBackupStatus ?? null,
		lastOffPcBackupAt: stored.lastOffPcBackupAt ?? null,
		lastOffPcBackupAgeSeconds,
		backupEncrypted: stored.backupEncrypted ?? null
	};
}
