// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { json, type RequestHandler } from '@sveltejs/kit';
import { and, desc, eq, ne } from 'drizzle-orm';
import {
	hashPasswordAsync,
	MAX_PASSWORD_LENGTH,
	SESSION_COOKIE_NAME,
	sha256Hex,
	toSafeCustomer,
	verifyPasswordAsync
} from '$lib/server/auth/customerAuth';
import { getDb, getPublicStorefrontConfigPayload } from '$lib/server/db';
import {
	customerAddresses,
	customers,
	customerSessions,
	orderItems,
	orders
} from '$lib/server/db/schema';
import { notifyBackofficeSync } from '$lib/server/syncStream';
import { SlidingWindowRateLimiter } from '$lib/server/utils/rateLimiter';

const passwordChangeRateLimiter = new SlidingWindowRateLimiter({
	pruneThreshold: 1000,
	maxEntries: 5000,
	bypassInTestEnv: false
});

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.customer) {
		return json({ error: 'Unauthorized', message: 'Please sign in to view your account.' }, { status: 401 });
	}

	const db = getDb();
	const customerRow = db
		.select()
		.from(customers)
		.where(eq(customers.id, locals.customer.id))
		.get();

	if (!customerRow || customerRow.status === 'BLOCKED') {
		return json({ error: 'Forbidden', message: 'Account unavailable.' }, { status: 403 });
	}

	if (!customerRow.emailVerified) {
		return json(
			{ error: 'Forbidden', message: 'Please verify your email address to access your account.' },
			{ status: 403 }
		);
	}

	const addresses = db
		.select()
		.from(customerAddresses)
		.where(eq(customerAddresses.customerId, customerRow.id))
		.orderBy(desc(customerAddresses.isDefault), desc(customerAddresses.updatedAt))
		.all();

	const customerOrders = db
		.select()
		.from(orders)
		.where(eq(orders.customerId, customerRow.id))
		.orderBy(desc(orders.createdAt))
		.all();

	const ordersWithItems = customerOrders.map((ord) => {
		const items = db
			.select()
			.from(orderItems)
			.where(eq(orderItems.orderId, ord.id))
			.all();
		let shippingAddress = null;
		try {
			shippingAddress = JSON.parse(ord.shippingAddressJson);
		} catch {}
		return {
			...ord,
			shippingAddress,
			items
		};
	});

	const config = getPublicStorefrontConfigPayload(db);

	return json(
		{
			customer: toSafeCustomer(customerRow),
			addresses,
			orders: ordersWithItems,
			paymentMethods: config.paymentMethods
		},
		{ headers: { 'Cache-Control': 'no-store' } }
	);
};

export const PATCH: RequestHandler = async ({ request, locals, cookies }) => {
	if (!locals.customer) {
		return json({ error: 'Unauthorized', message: 'Please sign in first.' }, { status: 401 });
	}

	if (!locals.customer.emailVerified) {
		return json(
			{ error: 'Forbidden', message: 'Please verify your email address to access your account.' },
			{ status: 403 }
		);
	}

	let body: {
		action?: 'UPDATE_PROFILE' | 'REQUEST_INVOICE_APPROVAL' | 'CHANGE_PASSWORD';
		name?: string;
		phone?: string;
		currentPassword?: string;
		newPassword?: string;
	};
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Bad Request', message: 'Invalid JSON body.' }, { status: 400 });
	}

	const db = getDb();
	const now = new Date().toISOString();

	if (body.action === 'CHANGE_PASSWORD') {
		if (!passwordChangeRateLimiter.check(`change_pw:${locals.customer.id}`, 10, 15 * 60 * 1000)) {
			return json(
				{
					error: 'Too Many Requests',
					message: 'Too many password change attempts. Please try again in 15 minutes.'
				},
				{ status: 429 }
			);
		}

		const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
		const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

		if (!currentPassword) {
			return json(
				{ error: 'Bad Request', message: 'Current password is required.' },
				{ status: 400 }
			);
		}
		if (newPassword.length < 8) {
			return json(
				{ error: 'Bad Request', message: 'New password must be at least 8 characters.' },
				{ status: 400 }
			);
		}
		if (newPassword.length > MAX_PASSWORD_LENGTH) {
			return json(
				{
					error: 'Bad Request',
					message: `New password must not exceed ${MAX_PASSWORD_LENGTH} characters.`
				},
				{ status: 400 }
			);
		}

		const customerRow = db
			.select()
			.from(customers)
			.where(eq(customers.id, locals.customer.id))
			.get();

		if (!customerRow || customerRow.status === 'BLOCKED') {
			return json({ error: 'Forbidden', message: 'Account unavailable.' }, { status: 403 });
		}

		const passwordValid = await verifyPasswordAsync(currentPassword, customerRow.passwordHash);
		if (!passwordValid) {
			return json(
				{ error: 'Forbidden', message: 'Current password is incorrect.' },
				{ status: 403 }
			);
		}

		const newHash = await hashPasswordAsync(newPassword);
		db.update(customers)
			.set({
				passwordHash: newHash,
				updatedAt: now
			})
			.where(eq(customers.id, locals.customer.id))
			.run();

		// Revoke any other active sessions while keeping the current session signed in
		const currentToken = cookies.get(SESSION_COOKIE_NAME);
		if (currentToken) {
			const currentHash = sha256Hex(currentToken);
			db.delete(customerSessions)
				.where(
					and(
						eq(customerSessions.customerId, locals.customer.id),
						ne(customerSessions.tokenHash, currentHash)
					)
				)
				.run();
		} else {
			db.delete(customerSessions)
				.where(eq(customerSessions.customerId, locals.customer.id))
				.run();
		}
	} else if (body.action === 'REQUEST_INVOICE_APPROVAL') {
		if (!locals.customer.emailVerified) {
			return json(
				{
					error: 'Forbidden',
					message: 'Please verify your email address before requesting Invoice Payment approval.'
				},
				{ status: 403 }
			);
		}

		db.update(customers)
			.set({
				invoiceRequested: true,
				invoiceRequestedAt: now,
				updatedAt: now
			})
			.where(eq(customers.id, locals.customer.id))
			.run();

		notifyBackofficeSync('INVOICE_APPROVAL_REQUESTED', locals.customer.id);
	} else {
		const nextName = (body.name ?? locals.customer.name).trim();
		if (nextName.length < 2) {
			return json({ error: 'Bad Request', message: 'Name must be at least 2 characters.' }, { status: 400 });
		}
		const nextPhone = body.phone !== undefined ? body.phone.trim() || null : locals.customer.phone;

		db.update(customers)
			.set({
				name: nextName,
				phone: nextPhone,
				updatedAt: now
			})
			.where(eq(customers.id, locals.customer.id))
			.run();

		notifyBackofficeSync('CUSTOMER_UPDATED', locals.customer.id);
	}

	const updated = db
		.select()
		.from(customers)
		.where(eq(customers.id, locals.customer.id))
		.get()!;

	return json({
		success: true,
		customer: toSafeCustomer(updated)
	});
};
