// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { SlidingWindowRateLimiter } from './rateLimiter';
import { clearApiAuthRateLimits, getConfiguredApiKey, verifyBearerToken } from '../auth/apiAuth';
import { resetDbForTesting } from '../db';
import { POST as checkoutPost } from '../../../routes/api/checkout/+server';
import { POST as paypalCreatePost } from '../../../routes/api/checkout/paypal/create/+server';
import { POST as checkoutConfirmPost } from '../../../routes/api/checkout/confirm/+server';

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

	it('prevents X-Forwarded-For spoofing from bypassing Bearer rate limit and does not penalize cookie-authenticated checkout/confirm', async () => {
		const origVitest = process.env.VITEST;
		const origNodeEnv = process.env.NODE_ENV;
		const origXffDepth = process.env.XFF_DEPTH;
		clearApiAuthRateLimits();
		try {
			delete process.env.VITEST;
			process.env.NODE_ENV = 'development';
			process.env.XFF_DEPTH = '1';
			const validKey = getConfiguredApiKey();

			// Attacker rotates spoofed leftmost XFF IPs while real rightmost IP stays 198.51.100.77
			for (let i = 0; i < 20; i++) {
				const res = verifyBearerToken(
					new Request('http://localhost/api/v1/storefront', {
						headers: {
							Authorization: 'Bearer bad_token',
							'x-forwarded-for': `1.2.3.${i}, 198.51.100.77`
						}
					})
				);
				expect(res.valid).toBe(false);
				expect(res.errorResponse?.status).toBe(401);
			}
			const spoofBlocked = verifyBearerToken(
				new Request('http://localhost/api/v1/storefront', {
					headers: {
						Authorization: `Bearer ${validKey}`,
						'x-forwarded-for': '9.9.9.9, 198.51.100.77'
					}
				})
			);
			expect(spoofBlocked.valid).toBe(false);
			expect(spoofBlocked.errorResponse?.status).toBe(429);

			// 25 cookie-authenticated customer calls to /api/checkout/confirm (no Authorization header)
			// must NOT accumulate failed Bearer attempts or lock out admin Bearer auth from that IP.
			for (let i = 0; i < 25; i++) {
				const confirmRes = await checkoutConfirmPost({
					request: new Request('http://localhost/api/checkout/confirm', {
						method: 'POST',
						headers: {
							'Content-Type': 'application/json',
							'x-forwarded-for': '198.51.100.88'
						},
						body: JSON.stringify({})
					}),
					locals: { customer: { id: 'cus_cookie_user', email: 'c@example.com' } },
					getClientAddress: () => '198.51.100.88'
				} as any);
				expect(confirmRes.status).toBe(400);
			}

			const adminStillAllowed = verifyBearerToken(
				new Request('http://localhost/api/v1/storefront', {
					headers: {
						Authorization: `Bearer ${validKey}`,
						'x-forwarded-for': '198.51.100.88'
					}
				}),
				undefined,
				'198.51.100.88'
			);
			expect(adminStillAllowed.valid).toBe(true);
		} finally {
			clearApiAuthRateLimits();
			if (origVitest === undefined) delete process.env.VITEST;
			else process.env.VITEST = origVitest;
			if (origNodeEnv === undefined) delete process.env.NODE_ENV;
			else process.env.NODE_ENV = origNodeEnv;
			if (origXffDepth === undefined) delete process.env.XFF_DEPTH;
			else process.env.XFF_DEPTH = origXffDepth;
		}
	});

	it('rate-limits /api/checkout and /api/checkout/paypal/create with 429 after 10 attempts per customer', async () => {
		resetDbForTesting();
		const origVitest = process.env.VITEST;
		const origNodeEnv = process.env.NODE_ENV;
		try {
			delete process.env.VITEST;
			process.env.NODE_ENV = 'development';
			const customerId = `cus_rl_${Date.now()}`;

			for (let i = 0; i < 10; i++) {
				const res = await checkoutPost({
					request: new Request('http://localhost/api/checkout', {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: 'not-json'
					}),
					locals: { customer: { id: customerId, email: 'rl@example.com' } },
					getClientAddress: () => '192.0.2.10'
				} as any);
				expect(res.status).not.toBe(429);
			}
			const checkoutLimited = await checkoutPost({
				request: new Request('http://localhost/api/checkout', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: '{}'
				}),
				locals: { customer: { id: customerId, email: 'rl@example.com' } },
				getClientAddress: () => '192.0.2.10'
			} as any);
			expect(checkoutLimited.status).toBe(429);

			for (let i = 0; i < 10; i++) {
				const res = await paypalCreatePost({
					request: new Request('http://localhost/api/checkout/paypal/create', {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: '{}'
					}),
					locals: { customer: { id: customerId, email: 'rl@example.com' } },
					getClientAddress: () => '192.0.2.11'
				} as any);
				expect(res.status).toBe(400);
			}
			const paypalLimited = await paypalCreatePost({
				request: new Request('http://localhost/api/checkout/paypal/create', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: '{}'
				}),
				locals: { customer: { id: customerId, email: 'rl@example.com' } },
				getClientAddress: () => '192.0.2.11'
			} as any);
			expect(paypalLimited.status).toBe(429);
		} finally {
			if (origVitest === undefined) delete process.env.VITEST;
			else process.env.VITEST = origVitest;
			if (origNodeEnv === undefined) delete process.env.NODE_ENV;
			else process.env.NODE_ENV = origNodeEnv;
		}
	});
});
