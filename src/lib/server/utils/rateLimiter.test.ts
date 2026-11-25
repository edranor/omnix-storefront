import { describe, expect, it } from 'vitest';
import { SlidingWindowRateLimiter } from './rateLimiter';
import { clearApiAuthRateLimits, getConfiguredApiKey, verifyBearerToken } from '../auth/apiAuth';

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

	it('enforces hard maxEntries memory cap via LRU eviction under unique-key flood', () => {
		const limiter = new SlidingWindowRateLimiter({
			bypassInTestEnv: false,
			pruneThreshold: 100,
			maxEntries: 5
		});

		for (let i = 0; i < 50; i++) {
			expect(limiter.check(`flood:${i}`, 1, 60_000)).toBe(true);
			expect(limiter.size).toBeLessThanOrEqual(5);
		}
		expect(limiter.size).toBe(5);
		// Most recent keys are still tracked
		expect(limiter.check('flood:49', 1, 60_000)).toBe(false);
		expect(limiter.peek('flood:49', 1, 60_000)).toBe(false);
		expect(limiter.peek('never:seen', 1, 60_000)).toBe(true);
	});

	it('rate-limits repeated failed Bearer token attempts with 429', () => {
		const origVitest = process.env.VITEST;
		const origNodeEnv = process.env.NODE_ENV;
		clearApiAuthRateLimits();
		try {
			delete process.env.VITEST;
			process.env.NODE_ENV = 'development';
			const validKey = getConfiguredApiKey();

			for (let i = 0; i < 20; i++) {
				const res = verifyBearerToken(
					new Request('http://localhost/api/v1/storefront', {
						headers: {
							Authorization: 'Bearer invalid_token',
							'x-forwarded-for': '203.0.113.42'
						}
					})
				);
				expect(res.valid).toBe(false);
				expect(res.errorResponse?.status).toBe(401);
			}

			// 21st attempt from same IP is blocked with 429 even with valid token
			const blocked = verifyBearerToken(
				new Request('http://localhost/api/v1/storefront', {
					headers: {
						Authorization: `Bearer ${validKey}`,
						'x-forwarded-for': '203.0.113.42'
					}
				})
			);
			expect(blocked.valid).toBe(false);
			expect(blocked.errorResponse?.status).toBe(429);

			// Different IP with valid token still succeeds
			const otherIp = verifyBearerToken(
				new Request('http://localhost/api/v1/storefront', {
					headers: {
						Authorization: `Bearer ${validKey}`,
						'x-forwarded-for': '203.0.113.99'
					}
				})
			);
			expect(otherIp.valid).toBe(true);
		} finally {
			clearApiAuthRateLimits();
			if (origVitest === undefined) delete process.env.VITEST;
			else process.env.VITEST = origVitest;
			if (origNodeEnv === undefined) delete process.env.NODE_ENV;
			else process.env.NODE_ENV = origNodeEnv;
		}
	});
});
