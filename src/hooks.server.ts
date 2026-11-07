import type { RequestEvent } from '@sveltejs/kit';
import {
	expireStaleCheckoutLocks,
	getCustomerFromSessionToken,
	SESSION_COOKIE_NAME
} from '$lib/server/auth/customerAuth';

let lastLockCleanupMs = 0;

export const handle = async ({
	event,
	resolve
}: {
	event: RequestEvent;
	resolve: (event: RequestEvent) => Promise<Response> | Response;
}) => {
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

	return resolve(event);
};
