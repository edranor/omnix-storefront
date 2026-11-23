import { isTestEnvironment } from './runtimeEnv';

export interface SlidingWindowRateLimiterOptions {
	pruneThreshold?: number;
	bypassInTestEnv?: boolean;
	nowFn?: () => number;
}

/**
 * In-memory sliding-window rate limiter with automatic stale-entry pruning.
 */
export class SlidingWindowRateLimiter {
	private readonly buckets = new Map<string, { timestamps: number[]; windowMs: number }>();
	private readonly pruneThreshold: number;
	private readonly bypassInTestEnv: boolean;
	private readonly nowFn: () => number;

	constructor(options: SlidingWindowRateLimiterOptions = {}) {
		this.pruneThreshold = options.pruneThreshold ?? 1000;
		this.bypassInTestEnv = options.bypassInTestEnv ?? true;
		this.nowFn = options.nowFn ?? (() => Date.now());
	}

	get size(): number {
		return this.buckets.size;
	}

	check(key: string, maxAttempts: number, windowMs: number): boolean {
		if (this.bypassInTestEnv && isTestEnvironment()) {
			return true;
		}

		const now = this.nowFn();
		if (this.buckets.size > this.pruneThreshold) {
			for (const [k, entry] of this.buckets.entries()) {
				const valid = entry.timestamps.filter((ts) => now - ts < entry.windowMs);
				if (valid.length === 0) {
					this.buckets.delete(k);
				} else {
					this.buckets.set(k, { timestamps: valid, windowMs: entry.windowMs });
				}
			}
		}

		const existing = this.buckets.get(key);
		const recent = (existing?.timestamps || []).filter((ts) => now - ts < windowMs);
		const effectiveWindowMs = Math.max(existing?.windowMs ?? 0, windowMs);
		if (recent.length >= maxAttempts) {
			this.buckets.set(key, { timestamps: recent, windowMs: effectiveWindowMs });
			return false;
		}

		recent.push(now);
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
