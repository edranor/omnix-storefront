// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { json, type RequestHandler } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import {
	checkAuthRateLimit,
	createCustomerSession,
	MAX_PASSWORD_LENGTH,
	performDummyPasswordCheckAsync,
	resetAuthRateLimit,
	SESSION_COOKIE_NAME,
	toSafeCustomer,
	verifyPasswordAsync
} from '$lib/server/auth/customerAuth';
import { getDb } from '$lib/server/db';
import { customers } from '$lib/server/db/schema';
import { getLatestDevVerificationCode, isDevEmailPreviewEnabled } from '$lib/server/email';

export const POST: RequestHandler = async ({ request, cookies, getClientAddress }) => {
	let clientIp = 'unknown';
	try {
		clientIp = getClientAddress();
	} catch {}

	let body: { email?: string; password?: string };
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Bad Request', message: 'Invalid JSON request body.' }, { status: 400 });
	}

	const email = (body.email || '').trim().toLowerCase();
	const password = body.password || '';

	if (!email || typeof password !== 'string' || !password) {
		return json(
			{ error: 'Bad Request', message: 'Please enter both your email address and password.' },
			{ status: 400 }
		);
	}
	if (password.length > MAX_PASSWORD_LENGTH) {
		return json(
			{ error: 'Unauthorized', message: 'Invalid email address or password.' },
			{ status: 401 }
		);
	}

	if (
		!checkAuthRateLimit(`login:${clientIp}`, 5, 15 * 60 * 1000) ||
		!checkAuthRateLimit(`login_email:${email}`, 5, 15 * 60 * 1000)
	) {
		return json(
			{
				error: 'Too Many Requests',
				message: 'Too many failed sign-in attempts. Please wait 15 minutes before trying again.'
			},
			{ status: 429 }
		);
	}

	const db = getDb();
	const customerRow = db.select().from(customers).where(eq(customers.email, email)).get();

	if (
		!customerRow ||
		customerRow.passwordHash === 'LEGACY_UNCLAIMED' ||
		customerRow.passwordHash.startsWith('CLAIM_PENDING:')
	) {
		await performDummyPasswordCheckAsync(password);
		return json(
			{ error: 'Unauthorized', message: 'Invalid email address or password.' },
			{ status: 401 }
		);
	}

	if (!(await verifyPasswordAsync(password, customerRow.passwordHash))) {
		return json(
			{ error: 'Unauthorized', message: 'Invalid email address or password.' },
			{ status: 401 }
		);
	}

	if (customerRow.status === 'BLOCKED') {
		return json(
			{
				error: 'Forbidden',
				message: 'This account has been suspended. Please contact the store owner for assistance.'
			},
			{ status: 403 }
		);
	}

	resetAuthRateLimit(`login_email:${email}`);

	const session = createCustomerSession(customerRow.id);
	cookies.set(SESSION_COOKIE_NAME, session.token, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: process.env.NODE_ENV === 'production',
		expires: session.expiresAt
	});

	const safe = toSafeCustomer(customerRow);
	return json({
		success: true,
		customer: safe,
		...(!safe.emailVerified && isDevEmailPreviewEnabled()
			? { devVerificationCode: getLatestDevVerificationCode(email) }
			: {})
	});
};
