export interface SlidingWindowRateLimiterOptions {
	pruneThreshold?: number;
	bypassInTestEnv?: boolean;
	nowFn?: () => number;
}

/**
 * In-memory sliding-window rate limiter with automatic stale-entry pruning.
 */
export class SlidingWindowRateLimiter {
	private readonly buckets = new Map<string, number[]>();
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
		if (
			this.bypassInTestEnv &&
			(process.env.NODE_ENV === 'test' || process.env.VITEST === 'true')
		) {
			return true;
		}

		const now = this.nowFn();
		if (this.buckets.size > this.pruneThreshold) {
			for (const [k, timestamps] of this.buckets.entries()) {
				const valid = timestamps.filter((ts) => now - ts < windowMs);
				if (valid.length === 0) {
					this.buckets.delete(k);
				} else {
					this.buckets.set(k, valid);
				}
			}
		}

		const recent = (this.buckets.get(key) || []).filter((ts) => now - ts < windowMs);
		if (recent.length >= maxAttempts) {
			this.buckets.set(key, recent);
			return false;
		}

		recent.push(now);
		this.buckets.set(key, recent);
		return true;
	}

	reset(key: string): void {
		this.buckets.delete(key);
	}

	clear(): void {
		this.buckets.clear();
	}
}
