// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { isTestEnvironment } from './runtimeEnv';

export interface SlidingWindowRateLimiterOptions {
	pruneThreshold?: number;
	maxEntries?: number;
	bypassInTestEnv?: boolean;
	nowFn?: () => number;
}

/**
 * In-memory sliding-window rate limiter with automatic stale-entry pruning
 * and a hard maximum memory cap (LRU eviction when full).
 */
export class SlidingWindowRateLimiter {
	private readonly buckets = new Map<string, { timestamps: number[]; windowMs: number }>();
	private readonly pruneThreshold: number;
	private readonly maxEntries: number;
	private readonly bypassInTestEnv: boolean;
	private readonly nowFn: () => number;

	constructor(options: SlidingWindowRateLimiterOptions = {}) {
		this.pruneThreshold = options.pruneThreshold ?? 1000;
		this.maxEntries = Math.max(1, options.maxEntries ?? 10_000);
		this.bypassInTestEnv = options.bypassInTestEnv ?? true;
		this.nowFn = options.nowFn ?? (() => Date.now());
	}

	get size(): number {
		return this.buckets.size;
	}

	private pruneExpired(now: number): void {
		for (const [k, entry] of this.buckets.entries()) {
			const valid = entry.timestamps.filter((ts) => now - ts < entry.windowMs);
			if (valid.length === 0) {
				this.buckets.delete(k);
			} else if (valid.length !== entry.timestamps.length) {
				this.buckets.set(k, { timestamps: valid, windowMs: entry.windowMs });
			}
		}
	}

	private enforceMaxEntries(now: number, incomingKey: string): void {
		if (this.buckets.has(incomingKey) || this.buckets.size < this.maxEntries) {
			return;
		}
		this.pruneExpired(now);
		while (this.buckets.size >= this.maxEntries) {
			const oldestKey = this.buckets.keys().next().value;
			if (oldestKey === undefined) break;
			this.buckets.delete(oldestKey);
		}
	}

	/**
	 * Read-only check whether a key is currently below maxAttempts without recording a new attempt.
	 */
	peek(key: string, maxAttempts: number, windowMs: number): boolean {
		if (this.bypassInTestEnv && isTestEnvironment()) {
			return true;
		}
		const existing = this.buckets.get(key);
		if (!existing) return true;
		const now = this.nowFn();
		const recent = existing.timestamps.filter((ts) => now - ts < windowMs);
		return recent.length < maxAttempts;
	}

	check(key: string, maxAttempts: number, windowMs: number): boolean {
		if (this.bypassInTestEnv && isTestEnvironment()) {
			return true;
		}

		const now = this.nowFn();
		if (this.buckets.size > this.pruneThreshold) {
			this.pruneExpired(now);
		}
		this.enforceMaxEntries(now, key);

		const existing = this.buckets.get(key);
		const recent = (existing?.timestamps || []).filter((ts) => now - ts < windowMs);
		const effectiveWindowMs = Math.max(existing?.windowMs ?? 0, windowMs);
		if (recent.length >= maxAttempts) {
			this.buckets.delete(key);
			this.buckets.set(key, { timestamps: recent, windowMs: effectiveWindowMs });
			return false;
		}

		recent.push(now);
		this.buckets.delete(key);
		this.buckets.set(key, { timestamps: recent, windowMs: effectiveWindowMs });
		return true;
	}

	reset(key: string): void {
		this.buckets.delete(key);
	}

	clear(): void {
		this.buckets.clear();
	}
}
