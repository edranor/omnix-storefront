import { json, type RequestHandler } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import {
	checkAuthRateLimit,
	createCustomerSession,
	hashPasswordAsync,
	issueEmailVerificationCode,
	SESSION_COOKIE_NAME,
	toSafeCustomer
} from '$lib/server/auth/customerAuth';
import { getDb, getStorefrontConfigPayload } from '$lib/server/db';
import { customerAddresses, customers } from '$lib/server/db/schema';
import { isDevEmailPreviewEnabled, sendTransactionalEmail } from '$lib/server/email';
import { notifyBackofficeSync } from '$lib/server/syncStream';
import { createUlid } from '$lib/server/utils/ulid';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const POST: RequestHandler = async ({ request, cookies, getClientAddress }) => {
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
	if (password.length < 8) {
		return json(
			{ error: 'Bad Request', message: 'Password must be at least 8 characters long.' },
			{ status: 400 }
		);
	}

	const db = getDb();
	const existing = db.select().from(customers).where(eq(customers.email, email)).get();
	const isLegacyClaim = Boolean(
		existing &&
		(existing.passwordHash === 'LEGACY_UNCLAIMED' || existing.passwordHash.startsWith('CLAIM_PENDING:'))
	);

	if (existing && !isLegacyClaim) {
		return json(
			{
				error: 'Conflict',
				message: 'An account with this email address already exists. Please sign in instead.'
			},
			{ status: 409 }
		);
	}

	const now = new Date().toISOString();
	const customerId = existing ? existing.id : `cus_${createUlid()}`;
	const passwordHash = await hashPasswordAsync(password);

	if (existing) {
		db.update(customers)
			.set({
				passwordHash: `CLAIM_PENDING:${passwordHash}`,
				updatedAt: now
			})
			.where(eq(customers.id, existing.id))
			.run();
	} else {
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
	}

	if (!isLegacyClaim && body.address && body.address.line1?.trim() && body.address.city?.trim() && body.address.postcode?.trim()) {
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
	const recipientGreetingName = existing ? existing.name : name;
	await sendTransactionalEmail({
		to: email,
		subject: `${config.branding.storeName} — Verify your email address`,
		text: `Hello ${recipientGreetingName},\n\nWelcome to ${config.branding.storeName}.\n\nYour 6-digit email verification code is: ${code}\n\nThis code is valid for 15 minutes.\n\nBest regards,\n${config.branding.storeName}`,
		verificationCode: code
	});

	if (!isLegacyClaim) {
		const session = createCustomerSession(customerId);
		cookies.set(SESSION_COOKIE_NAME, session.token, {
			path: '/',
			httpOnly: true,
			sameSite: 'lax',
			secure: process.env.NODE_ENV === 'production',
			expires: session.expiresAt
		});
	}

	notifyBackofficeSync('CUSTOMER_UPDATED', customerId);

	const createdRow = db.select().from(customers).where(eq(customers.id, customerId)).get()!;
	return json(
		{
			success: true,
			customer: toSafeCustomer(createdRow),
			...(isDevEmailPreviewEnabled() ? { devVerificationCode: code } : {})
		},
		{ status: 201 }
	);
};
