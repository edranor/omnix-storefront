import { describe, expect, it } from 'vitest';
import { SlidingWindowRateLimiter } from './rateLimiter';

describe('SlidingWindowRateLimiter', () => {
	it('allows requests up to maxAttempts and blocks subsequent requests within window', () => {
		let now = 1_000_000;
		const limiter = new SlidingWindowRateLimiter({
			bypassInTestEnv: false,
			nowFn: () => now
		});

		expect(limiter.check('ip:1.2.3.4', 3, 60_000)).toBe(true);
		expect(limiter.check('ip:1.2.3.4', 3, 60_000)).toBe(true);
		expect(limiter.check('ip:1.2.3.4', 3, 60_000)).toBe(true);
		expect(limiter.check('ip:1.2.3.4', 3, 60_000)).toBe(false);

		// Different key is unaffected
		expect(limiter.check('ip:5.6.7.8', 3, 60_000)).toBe(true);

		// Advance past window expiry
		now += 61_000;
		expect(limiter.check('ip:1.2.3.4', 3, 60_000)).toBe(true);
	});

	it('supports reset(key) and clear()', () => {
		const limiter = new SlidingWindowRateLimiter({ bypassInTestEnv: false });
		expect(limiter.check('user:a', 1, 60_000)).toBe(true);
		expect(limiter.check('user:a', 1, 60_000)).toBe(false);

		limiter.reset('user:a');
		expect(limiter.check('user:a', 1, 60_000)).toBe(true);

		limiter.clear();
		expect(limiter.check('user:a', 1, 60_000)).toBe(true);
	});

	it('prunes expired entries when map size exceeds pruneThreshold', () => {
		let now = 10_000;
		const limiter = new SlidingWindowRateLimiter({
			bypassInTestEnv: false,
			pruneThreshold: 2,
			nowFn: () => now
		});

		expect(limiter.check('k1', 5, 1_000)).toBe(true);
		expect(limiter.check('k2', 5, 1_000)).toBe(true);
		expect(limiter.check('k3', 5, 1_000)).toBe(true);
		expect(limiter.size).toBe(3);

		now += 2_000;
		// Triggers pruning of k1, k2, k3 before inserting k4
		expect(limiter.check('k4', 5, 1_000)).toBe(true);
		expect(limiter.size).toBe(1);
	});

	it('respects each bucket own windowMs when pruning is triggered by a shorter-window check', () => {
		let now = 10_000;
		const limiter = new SlidingWindowRateLimiter({
			bypassInTestEnv: false,
			pruneThreshold: 1,
			nowFn: () => now
		});

		// Long 60s bucket with max 1 attempt
		expect(limiter.check('long:key', 1, 60_000)).toBe(true);
		// Short 1s bucket so size > pruneThreshold (2 > 1)
		expect(limiter.check('short:key', 5, 1_000)).toBe(true);

		// Advance 5s (past short window, still well inside long 60s window)
		now += 5_000;
		// Trigger pruning using a 1s window check
		expect(limiter.check('other:short', 5, 1_000)).toBe(true);

		// Long bucket must NOT have been prematurely evicted
		expect(limiter.check('long:key', 1, 60_000)).toBe(false);
	});
});
