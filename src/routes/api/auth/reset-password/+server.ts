// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { json, type RequestHandler } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import {
	checkAuthRateLimit,
	createCustomerSession,
	hashPasswordAsync,
	MAX_PASSWORD_LENGTH,
	revokeAllCustomerSessions,
	SESSION_COOKIE_NAME,
	toSafeCustomer,
	verifyEmailCode
} from '$lib/server/auth/customerAuth';
import { getDb } from '$lib/server/db';
import { customers } from '$lib/server/db/schema';
import { notifyBackofficeSync } from '$lib/server/syncStream';

export const POST: RequestHandler = async ({ request, cookies, getClientAddress }) => {
	let clientIp = 'unknown';
	try {
		clientIp = getClientAddress();
	} catch {}

	let body: { email?: string; code?: string; newPassword?: string };
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Bad Request', message: 'Invalid JSON request body.' }, { status: 400 });
	}

	const email = (body.email || '').trim().toLowerCase();
	const code = (body.code || '').trim();
	const newPassword = body.newPassword || '';

	if (!email || !code || !newPassword) {
		return json(
			{
				error: 'Bad Request',
				message: 'Email address, 6-digit verification code, and new password are required.'
			},
			{ status: 400 }
		);
	}

	if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > MAX_PASSWORD_LENGTH) {
		return json(
			{
				error: 'Bad Request',
				message: `New password must be between 8 and ${MAX_PASSWORD_LENGTH} characters long.`
			},
			{ status: 400 }
		);
	}

	if (
		!checkAuthRateLimit(`reset:${clientIp}`, 10, 15 * 60 * 1000) ||
		!checkAuthRateLimit(`reset_email:${email}`, 10, 15 * 60 * 1000)
	) {
		return json(
			{ error: 'Too Many Requests', message: 'Too many reset attempts. Please wait 15 minutes.' },
			{ status: 429 }
		);
	}

	const result = verifyEmailCode(email, code, 'RESET_PASSWORD');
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

	const nowIso = new Date().toISOString();
	const newPasswordHash = await hashPasswordAsync(newPassword);

	db.update(customers)
		.set({
			passwordHash: newPasswordHash,
			emailVerified: true,
			updatedAt: nowIso
		})
		.where(eq(customers.id, customerRow.id))
		.run();

	// Invalidate any existing sessions for security
	revokeAllCustomerSessions(customerRow.id);

	// Issue new session
	const session = createCustomerSession(customerRow.id);
	cookies.set(SESSION_COOKIE_NAME, session.token, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: process.env.NODE_ENV === 'production',
		expires: session.expiresAt
	});

	notifyBackofficeSync('CUSTOMER_UPDATED', customerRow.id);

	const updatedCustomer = db
		.select()
		.from(customers)
		.where(eq(customers.id, customerRow.id))
		.get();

	return json({
		success: true,
		message: 'Your password has been successfully reset.',
		customer: updatedCustomer ? toSafeCustomer(updatedCustomer) : undefined
	});
};
