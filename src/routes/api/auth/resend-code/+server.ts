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

export const POST: RequestHandler = async ({ request, locals, getClientAddress }) => {
	let clientIp = 'unknown';
	try {
		clientIp = getClientAddress();
	} catch {}

	let body: { email?: string } = {};
	try {
		body = await request.json();
	} catch {}

	const email = (body.email || locals.customer?.email || '').trim().toLowerCase();
	if (!email) {
		return json({ error: 'Bad Request', message: 'Email address is required.' }, { status: 400 });
	}

	if (
		!checkAuthRateLimit(`resend:${clientIp}`, 5, 60 * 60 * 1000) ||
		!checkAuthRateLimit(`resend_email:${email}`, 5, 60 * 60 * 1000)
	) {
		return json(
			{
				error: 'Too Many Requests',
				message: 'Too many verification code requests. Please wait before requesting another code.'
			},
			{ status: 429 }
		);
	}

	const db = getDb();
	const customerRow = db.select().from(customers).where(eq(customers.email, email)).get();
	let code: string | null = null;
	if (customerRow && customerRow.status !== 'BLOCKED' && !customerRow.emailVerified) {
		code = issueEmailVerificationCode(customerRow.id, email, 'VERIFY_EMAIL');
		const config = getStorefrontConfigPayload(db);
		await sendTransactionalEmail({
			to: email,
			subject: `${config.branding.storeName} — Your verification code`,
			text: `Hello ${customerRow.name},\n\nYour 6-digit verification code is: ${code}\n\nThis code is valid for 15 minutes.\n\nBest regards,\n${config.branding.storeName}`,
			verificationCode: code
		});
	}

	return json({
		success: true,
		message: 'If an unverified account matches that email address, a verification code has been sent.',
		...(isDevEmailPreviewEnabled() && code ? { devVerificationCode: code } : {})
	});
};
