import type { RequestEvent } from '@sveltejs/kit';
import {
	expireStaleCheckoutLocks,
	getCustomerFromSessionToken,
	SESSION_COOKIE_NAME
} from '$lib/server/auth/customerAuth';
import { recordCollectorPresence } from '$lib/server/metrics';
import { notifyBackofficeSync } from '$lib/server/syncStream';

let lastLockCleanupMs = 0;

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
		const origin = event.request.headers.get('origin');
		if (origin) {
			let originHost: string | null = null;
			try {
				originHost = new URL(origin).host;
			} catch {
				originHost = null;
			}
			if (!originHost || originHost !== event.url.host) {
				return new Response(
					JSON.stringify({ error: 'Forbidden', message: 'Cross-origin request blocked.' }),
					{ status: 403, headers: { 'Content-Type': 'application/json' } }
				);
			}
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
	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('X-Frame-Options', 'SAMEORIGIN');
	response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
	response.headers.set('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');

	if (!response.headers.has('Content-Security-Policy')) {
		const cspDirectives = [
			"default-src 'self'",
			"script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com https://js.stripe.com https://www.paypal.com https://*.paypalobjects.com",
			"style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
			"font-src 'self' https://fonts.gstatic.com data:",
			"img-src 'self' data: blob: https://flagcdn.com https://*.stripe.com https://*.paypal.com https://*.paypalobjects.com",
			"connect-src 'self' https://api.stripe.com https://www.paypal.com https://*.paypal.com",
			"frame-src 'self' https://js.stripe.com https://hooks.stripe.com https://www.paypal.com https://*.paypal.com",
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
