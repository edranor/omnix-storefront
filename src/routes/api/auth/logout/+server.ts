// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { json, type RequestHandler } from '@sveltejs/kit';
import {
	revokeCustomerSession,
	SESSION_COOKIE_NAME
} from '$lib/server/auth/customerAuth';
import { clearCheckoutPresence, clearCollectorPresence } from '$lib/server/metrics';
import { notifyBackofficeSync } from '$lib/server/syncStream';

export const POST: RequestHandler = async ({ cookies, locals }) => {
	if (locals.customer) {
		clearCollectorPresence(locals.customer.id);
		clearCheckoutPresence(locals.customer.id);
		notifyBackofficeSync('CUSTOMER_UPDATED');
	}
	const token = cookies.get(SESSION_COOKIE_NAME);
	revokeCustomerSession(token);
	cookies.delete(SESSION_COOKIE_NAME, { path: '/' });
	return json({ success: true });
};
