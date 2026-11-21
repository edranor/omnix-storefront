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
});
