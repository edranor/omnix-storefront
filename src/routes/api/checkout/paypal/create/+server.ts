// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getDb } from '$lib/server/db';
import { orders } from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';
import { isPayPalConfigured, createPayPalOrder } from '$lib/server/paypal';
import { SlidingWindowRateLimiter } from '$lib/server/utils/rateLimiter';

const paypalCreateRateLimiter = new SlidingWindowRateLimiter({
	pruneThreshold: 1000,
	maxEntries: 5000
});

export const POST: RequestHandler = async ({ request, locals, getClientAddress }) => {
	if (!locals.customer) {
		return json({ error: 'Unauthorized', message: 'Authentication required.' }, { status: 401 });
	}

	let clientIp = 'unknown';
	try {
		clientIp = getClientAddress();
	} catch {}

	if (
		!paypalCreateRateLimiter.check(`paypal_create_customer:${locals.customer.id}`, 10, 15 * 60 * 1000) ||
		!paypalCreateRateLimiter.check(`paypal_create_ip:${clientIp}`, 20, 15 * 60 * 1000)
	) {
		return json(
			{
				error: 'Too Many Requests',
				message: 'Too many payment initialization attempts. Please wait a few minutes before trying again.'
			},
			{ status: 429 }
		);
	}

	let body: { orderId?: string } = {};
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Bad Request', message: 'Invalid JSON body.' }, { status: 400 });
	}

	if (!body.orderId) {
		return json({ error: 'Bad Request', message: 'Missing orderId.' }, { status: 400 });
	}

	const db = getDb();
	const orderRow = db.select().from(orders).where(eq(orders.id, body.orderId)).get();
	if (!orderRow) {
		return json({ error: 'NotFound', message: 'Order not found.' }, { status: 404 });
	}

	if (orderRow.customerId !== locals.customer.id) {
		return json({ error: 'Forbidden', message: 'Order does not belong to current user.' }, { status: 403 });
	}

	if (orderRow.status !== 'CHECKOUT_LOCK') {
		return json(
			{ error: 'Conflict', message: `Order cannot be paid (current status: ${orderRow.status}).` },
			{ status: 409 }
		);
	}
	if (orderRow.expiresAt && new Date(orderRow.expiresAt).getTime() <= Date.now()) {
		return json(
			{ error: 'Conflict', message: 'Checkout reservation has expired. Please restart checkout.' },
			{ status: 409 }
		);
	}

	if (orderRow.paymentMethod !== 'PAYPAL') {
		return json(
			{ error: 'BadRequest', message: `Order payment method is ${orderRow.paymentMethod}, not PAYPAL.` },
			{ status: 400 }
		);
	}

	if (!isPayPalConfigured()) {
		return json(
			{ error: 'ConfigError', message: 'PayPal is not configured on this server.' },
			{ status: 503 }
		);
	}

	let parsedShippingAddress: {
		recipientName?: string | null;
		line1?: string | null;
		line2?: string | null;
		city?: string | null;
		county?: string | null;
		postcode?: string | null;
		countryCode?: string | null;
	} | null = null;
	if (orderRow.shippingAddressJson) {
		try {
			const parsed = JSON.parse(orderRow.shippingAddressJson);
			if (parsed && typeof parsed === 'object') {
				parsedShippingAddress = parsed;
			}
		} catch {}
	}

	try {
		const paypalOrder = await createPayPalOrder({
			orderId: orderRow.id,
			orderNumber: orderRow.orderNumber,
			amount: orderRow.totalAmount,
			currency: orderRow.currency || 'GBP',
			customerName: orderRow.customerName,
			customerEmail: orderRow.customerEmail,
			shippingAddress: parsedShippingAddress
		});

		const nowIso = new Date().toISOString();
		db.update(orders)
			.set({
				paymentReference: `paypal_pending:${paypalOrder.id}`,
				updatedAt: nowIso
			})
			.where(eq(orders.id, orderRow.id))
			.run();

		return json({
			success: true,
			paypalOrderId: paypalOrder.id
		});
	} catch (err: any) {
		console.error('[PayPal create order error]', err);
		return json(
			{
				error: 'PaymentGatewayError',
				message: 'Unable to initialize PayPal payment at this time. Please try again.'
			},
			{ status: 502 }
		);
	}
};
