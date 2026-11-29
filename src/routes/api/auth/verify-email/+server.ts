// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { json, type RequestHandler } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import {
	checkAuthRateLimit,
	createCustomerSession,
	SESSION_COOKIE_NAME,
	toSafeCustomer,
	verifyEmailCode
} from '$lib/server/auth/customerAuth';
import { getDb } from '$lib/server/db';
import { customers } from '$lib/server/db/schema';
import { notifyBackofficeSync } from '$lib/server/syncStream';

export const POST: RequestHandler = async ({ request, locals, cookies, getClientAddress }) => {
	let clientIp = 'unknown';
	try {
		clientIp = getClientAddress();
	} catch {}

	if (!checkAuthRateLimit(`verify:${clientIp}`, 12, 15 * 60 * 1000)) {
		return json(
			{ error: 'Too Many Requests', message: 'Too many verification attempts. Please wait 15 minutes.' },
			{ status: 429 }
		);
	}

	let body: { email?: string; code?: string };
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Bad Request', message: 'Invalid JSON request body.' }, { status: 400 });
	}

	const email = (body.email || locals.customer?.email || '').trim().toLowerCase();
	const code = (body.code || '').trim();

	if (!email || !code) {
		return json(
			{ error: 'Bad Request', message: 'Email address and 6-digit verification code are required.' },
			{ status: 400 }
		);
	}

	const result = verifyEmailCode(email, code, 'VERIFY_EMAIL');
	if (!result.valid || !result.customerId) {
		return json(
			{
				error: 'Bad Request',
				message: 'Invalid or expired verification code. Please check the code or request a new one.'
			},
			{ status: 400 }
		);
	}

	const db = getDb();
	const customerRow = db
		.select()
		.from(customers)
		.where(eq(customers.id, result.customerId))
		.get();

	if (!customerRow) {
		return json({ error: 'Not Found', message: 'Account not found.' }, { status: 404 });
	}

	if (customerRow.status === 'BLOCKED') {
		return json({ error: 'Forbidden', message: 'This account is blocked.' }, { status: 403 });
	}

	if (!locals.customer || locals.customer.id !== customerRow.id) {
		const session = createCustomerSession(customerRow.id);
		cookies.set(SESSION_COOKIE_NAME, session.token, {
			path: '/',
			httpOnly: true,
			sameSite: 'lax',
			secure: process.env.NODE_ENV === 'production',
			expires: session.expiresAt
		});
	}

	notifyBackofficeSync('CUSTOMER_UPDATED', customerRow.id);

	return json({
		success: true,
		customer: toSafeCustomer(customerRow)
	});
};
