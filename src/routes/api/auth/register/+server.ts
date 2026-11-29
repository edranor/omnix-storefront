// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { json, type RequestHandler } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import {
	checkAuthRateLimit,
	hashPasswordAsync,
	issueEmailVerificationCode,
	MAX_PASSWORD_LENGTH,
	performDummyPasswordCheckAsync
} from '$lib/server/auth/customerAuth';
import { getDb, getStorefrontConfigPayload } from '$lib/server/db';
import { customerAddresses, customers } from '$lib/server/db/schema';
import { isDevEmailPreviewEnabled, sendTransactionalEmail } from '$lib/server/email';
import { notifyBackofficeSync } from '$lib/server/syncStream';
import { createUlid } from '$lib/server/utils/ulid';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const GENERIC_REGISTER_MESSAGE =
	'If this email address is eligible, we have sent verification instructions. Please check your inbox.';

export const POST: RequestHandler = async ({ request, getClientAddress }) => {
	let clientIp = 'unknown';
	try {
		clientIp = getClientAddress();
	} catch {}

	if (!checkAuthRateLimit(`register:${clientIp}`, 6, 15 * 60 * 1000)) {
		return json(
			{ error: 'Too Many Requests', message: 'Too many registration attempts. Please wait 15 minutes.' },
			{ status: 429 }
		);
	}

	let body: {
		name?: string;
		email?: string;
		password?: string;
		phone?: string;
		website?: string; // honeypot
		address?: {
			line1?: string;
			line2?: string;
			city?: string;
			county?: string;
			postcode?: string;
			countryCode?: string;
			countryName?: string;
		};
	};

	try {
		body = await request.json();
	} catch {
		return json({ error: 'Bad Request', message: 'Invalid JSON request body.' }, { status: 400 });
	}

	if (body.website && body.website.trim().length > 0) {
		return json({ error: 'Bad Request', message: 'Invalid submission.' }, { status: 400 });
	}

	const name = (body.name || '').trim();
	const email = (body.email || '').trim().toLowerCase();
	const password = body.password || '';
	const phone = (body.phone || '').trim() || null;

	if (!name || name.length < 2) {
		return json({ error: 'Bad Request', message: 'Please enter your full name.' }, { status: 400 });
	}
	if (!email || !EMAIL_REGEX.test(email)) {
		return json({ error: 'Bad Request', message: 'Please enter a valid email address.' }, { status: 400 });
	}
	if (typeof password !== 'string' || password.length < 8 || password.length > MAX_PASSWORD_LENGTH) {
		return json(
			{
				error: 'Bad Request',
				message: `Password must be between 8 and ${MAX_PASSWORD_LENGTH} characters long.`
			},
			{ status: 400 }
		);
	}

	const db = getDb();
	const existing = db.select().from(customers).where(eq(customers.email, email)).get();

	if (existing) {
		// Equalize timing with new registrations and avoid account enumeration or legacy pre-claim hijacking.
		await performDummyPasswordCheckAsync(password);
		if (existing.status !== 'BLOCKED') {
			const config = getStorefrontConfigPayload(db);
			const isLegacyUnclaimed =
				existing.passwordHash === 'LEGACY_UNCLAIMED' ||
				existing.passwordHash.startsWith('CLAIM_PENDING:');
			if (isLegacyUnclaimed) {
				await sendTransactionalEmail({
					to: email,
					subject: `${config.branding.storeName} — Activate your migrated account`,
					text: `Hello ${existing.name},\n\nYour historical ${config.branding.storeName} account has been migrated. To activate it securely, please use the "Forgot password?" option on the sign-in page to request a 6-digit reset code.\n\nIf you did not request this, you can safely ignore this email.\n\nBest regards,\n${config.branding.storeName}`
				});
			} else {
				await sendTransactionalEmail({
					to: email,
					subject: `${config.branding.storeName} — Sign-in reminder`,
					text: `Hello ${existing.name},\n\nSomeone attempted to register a new account using this email address on ${config.branding.storeName}. You already have an account—please sign in or use "Forgot password?" if you need to reset your password.\n\nIf this was not you, you can safely ignore this email.\n\nBest regards,\n${config.branding.storeName}`
				});
			}
		}

		return json(
			{
				success: true,
				message: GENERIC_REGISTER_MESSAGE
			},
			{ status: 201 }
		);
	}

	const now = new Date().toISOString();
	const customerId = `cus_${createUlid()}`;
	const passwordHash = await hashPasswordAsync(password);

	db.insert(customers)
		.values({
			id: customerId,
			email,
			passwordHash,
			name,
			phone,
			emailVerified: false,
			status: 'ACTIVE',
			invoiceRequested: false,
			invoiceRequestedAt: null,
			invoiceApproved: false,
			abandonedLocksCount: 0,
			lastAbandonedLockAt: null,
			notes: null,
			createdAt: now,
			updatedAt: now
		})
		.run();

	if (body.address && body.address.line1?.trim() && body.address.city?.trim() && body.address.postcode?.trim()) {
		db.insert(customerAddresses)
			.values({
				id: `adr_${createUlid()}`,
				customerId,
				label: 'Primary Delivery Address',
				recipientName: name,
				line1: body.address.line1.trim(),
				line2: body.address.line2?.trim() || null,
				city: body.address.city.trim(),
				county: body.address.county?.trim() || null,
				postcode: body.address.postcode.trim(),
				countryCode: (body.address.countryCode || 'GB').trim().toUpperCase(),
				countryName: (body.address.countryName || 'United Kingdom').trim(),
				isDefault: true,
				createdAt: now,
				updatedAt: now
			})
			.run();
	}

	const code = issueEmailVerificationCode(customerId, email, 'VERIFY_EMAIL');
	const config = getStorefrontConfigPayload(db);
	await sendTransactionalEmail({
		to: email,
		subject: `${config.branding.storeName} — Verify your email address`,
		text: `Hello ${name},\n\nWelcome to ${config.branding.storeName}.\n\nYour 6-digit email verification code is: ${code}\n\nThis code is valid for 15 minutes.\n\nBest regards,\n${config.branding.storeName}`,
		verificationCode: code
	});

	notifyBackofficeSync('CUSTOMER_UPDATED', customerId);

	return json(
		{
			success: true,
			message: GENERIC_REGISTER_MESSAGE,
			...(isDevEmailPreviewEnabled() ? { devVerificationCode: code } : {})
		},
		{ status: 201 }
	);
};
