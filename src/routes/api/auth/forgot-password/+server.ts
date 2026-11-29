// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { json, type RequestHandler } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import {
	checkAuthRateLimit,
	issueEmailVerificationCode
} from '$lib/server/auth/customerAuth';
import { getDb, getStorefrontConfigPayload } from '$lib/server/db';
import { customers } from '$lib/server/db/schema';
import { isDevEmailPreviewEnabled, sendTransactionalEmail } from '$lib/server/email';

export const POST: RequestHandler = async ({ request, getClientAddress }) => {
	let clientIp = 'unknown';
	try {
		clientIp = getClientAddress();
	} catch {}

	let body: { email?: string } = {};
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Bad Request', message: 'Invalid JSON request body.' }, { status: 400 });
	}

	const email = (body.email || '').trim().toLowerCase();
	if (!email) {
		return json({ error: 'Bad Request', message: 'Email address is required.' }, { status: 400 });
	}

	if (
		!checkAuthRateLimit(`forgot:${clientIp}`, 5, 60 * 60 * 1000) ||
		!checkAuthRateLimit(`forgot_email:${email}`, 5, 60 * 60 * 1000)
	) {
		return json(
			{
				error: 'Too Many Requests',
				message: 'Too many password reset requests. Please wait before requesting another code.'
			},
			{ status: 429 }
		);
	}

	const db = getDb();
	const customerRow = db.select().from(customers).where(eq(customers.email, email)).get();

	let code: string | null = null;
	if (customerRow && customerRow.status !== 'BLOCKED') {
		code = issueEmailVerificationCode(customerRow.id, email, 'RESET_PASSWORD');
		const config = getStorefrontConfigPayload(db);
		await sendTransactionalEmail({
			to: email,
			subject: `${config.branding.storeName} — Password reset code`,
			text: `Hello ${customerRow.name},\n\nA password reset request was received for your ${config.branding.storeName} account.\n\nYour 6-digit password reset code is: ${code}\n\nThis code is valid for 15 minutes. If you did not request this password reset, please ignore this email.\n\nBest regards,\n${config.branding.storeName}`,
			verificationCode: code
		});
	}

	return json({
		success: true,
		message: 'If an account matches that email address, a password reset code has been sent.',
		...(isDevEmailPreviewEnabled() && code ? { devVerificationCode: code } : {})
	});
};
