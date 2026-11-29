// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { RequestEvent } from '@sveltejs/kit';
import {
	expireStaleCheckoutLocks,
	getCustomerFromSessionToken,
	SESSION_COOKIE_NAME
} from '$lib/server/auth/customerAuth';
import { recordCollectorPresence } from '$lib/server/metrics';
import { notifyBackofficeSync } from '$lib/server/syncStream';

let lastLockCleanupMs = 0;

export const MAX_PUBLIC_BODY_BYTES = 256 * 1024; // 256 KiB cap for public non-/api/v1/ JSON endpoints

async function readBoundedBody(
	request: Request,
	maxBytes: number
): Promise<{ exceeded: boolean; bytes?: Uint8Array }> {
	const contentLengthHeader = request.headers.get('content-length');
	if (contentLengthHeader !== null) {
		const parsed = Number(contentLengthHeader);
		if (Number.isFinite(parsed) && parsed > maxBytes) {
			return { exceeded: true };
		}
	}
	if (!request.body) {
		return { exceeded: false };
	}

	const reader = request.body.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			if (value) {
				total += value.byteLength;
				if (total > maxBytes) {
					await reader.cancel();
					return { exceeded: true };
				}
				chunks.push(value);
			}
		}
	} finally {
		reader.releaseLock();
	}

	const combined = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		combined.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return { exceeded: false, bytes: combined };
}

function getExpectedOrigin(event: RequestEvent): string {
	const configured =
		process.env.ORIGIN?.trim() ||
		(process.env.NODE_ENV === 'production' ? process.env.PUBLIC_STOREFRONT_URL?.trim() : undefined);
	if (configured) {
		try {
			return new URL(configured).origin;
		} catch {
			// Fall back to event.url.origin if misconfigured
		}
	}
	return event.url.origin;
}

function isSameOriginHeader(headerValue: string, expectedOrigin: string): boolean {
	if (!headerValue || headerValue === 'null') return false;
	try {
		return new URL(headerValue).origin === expectedOrigin;
	} catch {
		return false;
	}
}

export const handle = async ({
	event,
	resolve
}: {
	event: RequestEvent;
	resolve: (event: RequestEvent) => Promise<Response> | Response;
}) => {
	if (
		event.request?.method &&
		event.url?.pathname &&
		['POST', 'PUT', 'PATCH', 'DELETE'].includes(event.request.method.toUpperCase()) &&
		!event.url.pathname.startsWith('/api/v1/')
	) {
		const isWebhookRoute = event.url.pathname.startsWith('/api/webhooks/');
		if (!isWebhookRoute) {
			const expectedOrigin = getExpectedOrigin(event);
			const secFetchSite = event.request.headers.get('sec-fetch-site')?.toLowerCase();
			if (secFetchSite === 'cross-site') {
				return new Response(
					JSON.stringify({ error: 'Forbidden', message: 'Cross-origin request blocked.' }),
					{ status: 403, headers: { 'Content-Type': 'application/json' } }
				);
			}

			const origin = event.request.headers.get('origin');
			const referer = event.request.headers.get('referer');

			const validOrigin = origin
				? isSameOriginHeader(origin, expectedOrigin)
				: referer
					? isSameOriginHeader(referer, expectedOrigin)
					: false;

			if (!validOrigin) {
				return new Response(
					JSON.stringify({ error: 'Forbidden', message: 'Cross-origin request blocked.' }),
					{ status: 403, headers: { 'Content-Type': 'application/json' } }
				);
			}
		}

		const bodyCheck = await readBoundedBody(event.request, MAX_PUBLIC_BODY_BYTES);
		if (bodyCheck.exceeded) {
			return new Response(
				JSON.stringify({
					error: 'Payload Too Large',
					message: 'Request body exceeds the maximum allowed size.'
				}),
				{ status: 413, headers: { 'Content-Type': 'application/json' } }
			);
		}
		if (bodyCheck.bytes !== undefined) {
			const boundedBody = new Uint8Array(bodyCheck.bytes);
			Object.defineProperty(event, 'request', {
				value: new Request(event.request.url, {
					method: event.request.method,
					headers: event.request.headers,
					body: boundedBody
				}),
				configurable: true,
				enumerable: true
			});
		}
	}

	const now = Date.now();
	if (now - lastLockCleanupMs > 30_000) {
		lastLockCleanupMs = now;
		try {
			expireStaleCheckoutLocks();
		} catch {
			// Ignore DB cleanup errors during boot
		}
	}

	const sessionToken = event.cookies.get(SESSION_COOKIE_NAME);
	event.locals.customer = getCustomerFromSessionToken(sessionToken);

	if (
		event.locals.customer &&
		event.url.pathname !== '/api/auth/logout' &&
		event.url.pathname !== '/api/auth/presence'
	) {
		const becameActive = recordCollectorPresence(event.locals.customer.id, 'ssr', 5_000);
		if (becameActive) {
			notifyBackofficeSync('CUSTOMER_UPDATED');
		}
	}

	const response = await resolve(event);
	const pathname = event.url?.pathname || '';
	if (
		pathname.startsWith('/api/v1/') ||
		pathname.startsWith('/api/account') ||
		pathname.startsWith('/api/auth/') ||
		pathname.startsWith('/api/checkout')
	) {
		if (!response.headers.has('Cache-Control')) {
			response.headers.set('Cache-Control', 'no-store');
		}
	}
	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('X-Frame-Options', 'SAMEORIGIN');
	response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
	response.headers.set('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');

	if (!response.headers.has('Content-Security-Policy')) {
		const cspDirectives = [
			"default-src 'self'",
			"script-src 'self' https://challenges.cloudflare.com https://js.stripe.com https://www.paypal.com https://*.paypal.com https://*.paypalobjects.com",
			"style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
			"font-src 'self' https://fonts.gstatic.com data:",
			"img-src 'self' data: blob: https://flagcdn.com https://*.stripe.com https://*.paypal.com https://*.paypalobjects.com",
			"connect-src 'self' https://api.stripe.com https://www.paypal.com https://*.paypal.com https://*.paypalobjects.com",
			"frame-src 'self' https://js.stripe.com https://hooks.stripe.com https://www.paypal.com https://*.paypal.com https://*.paypalobjects.com",
			"frame-ancestors 'self'",
			"object-src 'none'",
			"base-uri 'self'",
			"form-action 'self' https://*.paypal.com"
		].join('; ');
		response.headers.set('Content-Security-Policy', cspDirectives);
	}

	if (process.env.NODE_ENV === 'production') {
		response.headers.set(
			'Strict-Transport-Security',
			'max-age=31536000; includeSubDomains; preload'
		);
	}

	return response;
};
