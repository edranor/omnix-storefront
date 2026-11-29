// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, afterEach } from 'vitest';
import { handle as serverHandle } from './hooks.server';

function makeEvent(urlStr: string, method: string, headers: Record<string, string> = {}) {
	return {
		request: new Request(urlStr, { method, headers }),
		url: new URL(urlStr),
		cookies: { get: () => undefined },
		locals: {}
	} as any;
}

const okResolve = async () => new Response('ok', { status: 200 });

describe('hooks.server CSRF origin enforcement', () => {
	const origOriginEnv = process.env.ORIGIN;
	const origPublicUrl = process.env.PUBLIC_STOREFRONT_URL;

	afterEach(() => {
		if (origOriginEnv === undefined) delete process.env.ORIGIN;
		else process.env.ORIGIN = origOriginEnv;
		if (origPublicUrl === undefined) delete process.env.PUBLIC_STOREFRONT_URL;
		else process.env.PUBLIC_STOREFRONT_URL = origPublicUrl;
	});

	it('rejects mutating requests when both Origin and Referer headers are absent', async () => {
		for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
			const res = await serverHandle({
				event: makeEvent('https://shop.example.com/api/checkout', method),
				resolve: okResolve
			});
			expect(res.status).toBe(403);
		}
	});

	it('rejects Origin: null and malformed Origin headers', async () => {
		const resNull = await serverHandle({
			event: makeEvent('https://shop.example.com/api/checkout', 'POST', { Origin: 'null' }),
			resolve: okResolve
		});
		expect(resNull.status).toBe(403);

		const resBad = await serverHandle({
			event: makeEvent('https://shop.example.com/api/checkout', 'POST', { Origin: 'not-a-url' }),
			resolve: okResolve
		});
		expect(resBad.status).toBe(403);
	});

	it('rejects cross-origin and scheme-mismatched Origin headers', async () => {
		const resCross = await serverHandle({
			event: makeEvent('https://shop.example.com/api/checkout', 'POST', {
				Origin: 'https://evil.attacker'
			}),
			resolve: okResolve
		});
		expect(resCross.status).toBe(403);

		const resScheme = await serverHandle({
			event: makeEvent('https://shop.example.com/api/checkout', 'POST', {
				Origin: 'http://shop.example.com'
			}),
			resolve: okResolve
		});
		expect(resScheme.status).toBe(403);
	});

	it('rejects Sec-Fetch-Site: cross-site even with matching Origin', async () => {
		const res = await serverHandle({
			event: makeEvent('https://shop.example.com/api/checkout', 'POST', {
				Origin: 'https://shop.example.com',
				'Sec-Fetch-Site': 'cross-site'
			}),
			resolve: okResolve
		});
		expect(res.status).toBe(403);
	});

	it('allows same-origin Origin and same-origin Referer fallback', async () => {
		const resOrigin = await serverHandle({
			event: makeEvent('https://shop.example.com/api/checkout', 'POST', {
				Origin: 'https://shop.example.com',
				'Sec-Fetch-Site': 'same-origin'
			}),
			resolve: okResolve
		});
		expect(resOrigin.status).toBe(200);

		const resReferer = await serverHandle({
			event: makeEvent('https://shop.example.com/api/checkout', 'POST', {
				Referer: 'https://shop.example.com/checkout'
			}),
			resolve: okResolve
		});
		expect(resReferer.status).toBe(200);

		const resBadReferer = await serverHandle({
			event: makeEvent('https://shop.example.com/api/checkout', 'POST', {
				Referer: 'https://evil.attacker/phish'
			}),
			resolve: okResolve
		});
		expect(resBadReferer.status).toBe(403);
	});

	it('enforces configured ORIGIN over spoofed request host', async () => {
		process.env.ORIGIN = 'https://coins.example.co.uk';
		const spoofedRes = await serverHandle({
			event: makeEvent('https://evil.attacker/api/checkout', 'POST', {
				Origin: 'https://evil.attacker'
			}),
			resolve: okResolve
		});
		expect(spoofedRes.status).toBe(403);

		const validRes = await serverHandle({
			event: makeEvent('https://internal-host/api/checkout', 'POST', {
				Origin: 'https://coins.example.co.uk'
			}),
			resolve: okResolve
		});
		expect(validRes.status).toBe(200);
	});

	it('allows /api/v1/* mutating requests and GET requests without Origin', async () => {
		const apiRes = await serverHandle({
			event: makeEvent('https://shop.example.com/api/v1/listings', 'POST'),
			resolve: okResolve
		});
		expect(apiRes.status).toBe(200);

		const getRes = await serverHandle({
			event: makeEvent('https://shop.example.com/catalog', 'GET'),
			resolve: okResolve
		});
		expect(getRes.status).toBe(200);
	});

	it('sets strict Content-Security-Policy without unsafe-inline scripts and with frame-ancestors', async () => {
		const res = await serverHandle({
			event: makeEvent('https://shop.example.com/', 'GET'),
			resolve: okResolve
		});
		const csp = res.headers.get('Content-Security-Policy') || '';
		const scriptSrc = csp
			.split(';')
			.map((d) => d.trim())
			.find((d) => d.startsWith('script-src '));
		expect(scriptSrc).toBeDefined();
		expect(scriptSrc).not.toContain("'unsafe-inline'");
		expect(csp).toContain("frame-ancestors 'self'");
		expect(csp).toContain("object-src 'none'");
	});

	it('sets Cache-Control: no-store on sensitive API routes', async () => {
		for (const path of ['/api/v1/storefront', '/api/account', '/api/auth/login', '/api/checkout']) {
			const res = await serverHandle({
				event: makeEvent(`https://shop.example.com${path}`, 'GET'),
				resolve: okResolve
			});
			expect(res.headers.get('Cache-Control')).toBe('no-store');
		}
	});

	it('rejects oversized public JSON payloads (>256 KiB) with 413 while preserving valid bodies', async () => {
		// 1. Oversized Content-Length header -> 413
		const headerOversized = await serverHandle({
			event: makeEvent('https://shop.example.com/api/inquiries', 'POST', {
				Origin: 'https://shop.example.com',
				'Content-Length': String(300 * 1024)
			}),
			resolve: okResolve
		});
		expect(headerOversized.status).toBe(413);

		// 2. Oversized streamed body without Content-Length -> 413
		const hugeBody = 'x'.repeat(300 * 1024);
		const streamOversized = await serverHandle({
			event: {
				request: new Request('https://shop.example.com/api/inquiries', {
					method: 'POST',
					headers: { Origin: 'https://shop.example.com', 'Content-Type': 'application/json' },
					body: hugeBody
				}),
				url: new URL('https://shop.example.com/api/inquiries'),
				cookies: { get: () => undefined },
				locals: {}
			} as any,
			resolve: okResolve
		});
		expect(streamOversized.status).toBe(413);

		// 3. Normal small JSON body passes through intact and readable by downstream handler
		const validPayload = JSON.stringify({ message: 'Hello world' });
		let downstreamText = '';
		const validRes = await serverHandle({
			event: {
				request: new Request('https://shop.example.com/api/inquiries', {
					method: 'POST',
					headers: { Origin: 'https://shop.example.com', 'Content-Type': 'application/json' },
					body: validPayload
				}),
				url: new URL('https://shop.example.com/api/inquiries'),
				cookies: { get: () => undefined },
				locals: {}
			} as any,
			resolve: async (ev: any) => {
				downstreamText = await ev.request.text();
				return new Response('ok', { status: 200 });
			}
		});
		expect(validRes.status).toBe(200);
		expect(downstreamText).toBe(validPayload);
	});

	it('allows localhost mutations in development even when PUBLIC_STOREFRONT_URL is set to production domain', async () => {
		const origNodeEnv = process.env.NODE_ENV;
		const origOrigin = process.env.ORIGIN;
		const origPublicUrl = process.env.PUBLIC_STOREFRONT_URL;
		try {
			process.env.NODE_ENV = 'development';
			delete process.env.ORIGIN;
			process.env.PUBLIC_STOREFRONT_URL = 'https://coins.example.co.uk';

			const res = await serverHandle({
				event: makeEvent('http://localhost:5173/api/auth/login', 'POST', {
					Origin: 'http://localhost:5173'
				}),
				resolve: okResolve
			});
			expect(res.status).toBe(200);
		} finally {
			if (origNodeEnv === undefined) delete process.env.NODE_ENV;
			else process.env.NODE_ENV = origNodeEnv;
			if (origOrigin === undefined) delete process.env.ORIGIN;
			else process.env.ORIGIN = origOrigin;
			if (origPublicUrl === undefined) delete process.env.PUBLIC_STOREFRONT_URL;
			else process.env.PUBLIC_STOREFRONT_URL = origPublicUrl;
		}
	});

	it('exempts /api/webhooks/* from browser Origin CSRF checks while still capping body size', async () => {
		const allowed = await serverHandle({
			event: makeEvent('https://shop.example.com/api/webhooks/paypal', 'POST', {
				'Content-Type': 'application/json'
			}),
			resolve: okResolve
		});
		expect(allowed.status).toBe(200);

		const oversized = await serverHandle({
			event: makeEvent('https://shop.example.com/api/webhooks/paypal', 'POST', {
				'Content-Type': 'application/json',
				'Content-Length': String(300 * 1024)
			}),
			resolve: okResolve
		});
		expect(oversized.status).toBe(413);
	});
});
