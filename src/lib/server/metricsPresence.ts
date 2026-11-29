// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

export interface ZeroResultSearchEntry {
	query: string;
	count: number;
	lastSearchedAt: string;
}

const CHECKOUT_PRESENCE_TTL_MS = 2 * 60 * 1000; // 2 minutes heartbeat TTL
const COLLECTOR_PRESENCE_TTL_MS = 2 * 60 * 1000; // 2 minutes heartbeat TTL
const MAX_ZERO_SEARCH_TERMS = 100;
const MAX_TABS_PER_COLLECTOR = 16;
const MAX_PRESENCE_ENTRIES = 2000;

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
	const cleanTabId = (tabId.trim() || 'default').slice(0, 64);
	const now = Date.now();
	if (activeCollectorPresences.size >= MAX_PRESENCE_ENTRIES) {
		for (const [k, t] of activeCollectorPresences.entries()) {
			if (!hasUnexpiredTab(t, now)) {
				activeCollectorPresences.delete(k);
			}
		}
	}
	let tabs = activeCollectorPresences.get(key);
	const wasActive = hasUnexpiredTab(tabs, now);
	if (!tabs) {
		tabs = new Map<string, number>();
		activeCollectorPresences.set(key, tabs);
	}
	if (!tabs.has(cleanTabId) && tabs.size >= MAX_TABS_PER_COLLECTOR) {
		let oldestTab: string | null = null;
		let oldestExp = Infinity;
		for (const [id, exp] of tabs.entries()) {
			if (exp < oldestExp) {
				oldestExp = exp;
				oldestTab = id;
			}
		}
		if (oldestTab) tabs.delete(oldestTab);
	}
	tabs.set(cleanTabId, now + ttlMs);
	if (cleanTabId !== 'ssr') {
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

export function getActiveCollectorPresenceCount(): number {
	const now = Date.now();
	for (const [key, tabs] of activeCollectorPresences.entries()) {
		if (!hasUnexpiredTab(tabs, now)) {
			activeCollectorPresences.delete(key);
		}
	}
	return activeCollectorPresences.size;
}

export function recordCheckoutPresence(visitorId: string, itemCount: number): boolean {
	const key = visitorId.trim();
	if (!key) return false;
	if (itemCount <= 0) {
		return activeCheckoutPresences.delete(key);
	}
	const now = Date.now();
	if (activeCheckoutPresences.size >= MAX_PRESENCE_ENTRIES) {
		for (const [k, val] of activeCheckoutPresences.entries()) {
			if (val.expiresAtMs <= now) {
				activeCheckoutPresences.delete(k);
			}
		}
	}
	const prev = activeCheckoutPresences.get(key);
	const wasActive = Boolean(prev && prev.expiresAtMs > now);
	activeCheckoutPresences.set(key, {
		itemCount,
		expiresAtMs: now + CHECKOUT_PRESENCE_TTL_MS
	});
	return !wasActive || prev?.itemCount !== itemCount;
}

export function clearCheckoutPresence(visitorId: string): boolean {
	const key = visitorId.trim();
	if (!key) return false;
	return activeCheckoutPresences.delete(key);
}

export function getActiveCheckoutPresenceCount(): number {
	const now = Date.now();
	for (const [key, val] of activeCheckoutPresences.entries()) {
		if (val.expiresAtMs <= now) {
			activeCheckoutPresences.delete(key);
		}
	}
	return activeCheckoutPresences.size;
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

export function clearPresenceAndSearchMetrics(): void {
	zeroResultSearches.clear();
	activeCheckoutPresences.clear();
	activeCollectorPresences.clear();
}
