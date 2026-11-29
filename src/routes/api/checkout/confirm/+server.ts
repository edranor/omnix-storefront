// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { json, type RequestHandler } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { verifyBearerToken } from '$lib/server/auth/apiAuth';
import { getDb } from '$lib/server/db';
import { listings, orderItems, orders } from '$lib/server/db/schema';
import { finalizePaidOrder, OrderConflictError } from '$lib/server/orders/orderService';
import { createUlid } from '$lib/server/utils/ulid';
import { capturePayPalOrder } from '$lib/server/paypal';

export const POST: RequestHandler = async ({ request, locals, getClientAddress }) => {
	const hasCustomer = Boolean(locals.customer);
	const hasAuthHeader = Boolean(
		request.headers.get('authorization') || request.headers.get('Authorization')
	);
	let clientIp: string | undefined;
	try {
		clientIp = getClientAddress();
	} catch {}

	const auth =
		hasAuthHeader || !hasCustomer
			? verifyBearerToken(request, undefined, clientIp)
			: { valid: false };

	if (!hasCustomer && !auth.valid) {
		if (auth.errorResponse?.status === 429) {
			return auth.errorResponse;
		}
		return json({ error: 'Unauthorized', message: 'Authentication required.' }, { status: 401 });
	}

	let body: {
		orderId?: string;
		paypalOrderId?: string;
		paymentReference?: string;
		simulatedDevPayment?: boolean;
	};
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Bad Request', message: 'Invalid JSON body.' }, { status: 400 });
	}

	const orderId = (body.orderId || '').trim();
	if (!orderId) {
		return json({ error: 'Bad Request', message: 'Order ID is required.' }, { status: 400 });
	}

	const db = getDb();
	const orderQuery = auth.valid
		? eq(orders.id, orderId)
		: and(eq(orders.id, orderId), eq(orders.customerId, locals.customer!.id));

	const orderRow = db
		.select()
		.from(orders)
		.where(orderQuery)
		.get();

	if (!orderRow) {
		return json({ error: 'Not Found', message: 'Order not found.' }, { status: 404 });
	}

	if (orderRow.status === 'PAID' || orderRow.status === 'DISPATCHED') {
		return json({ success: true, order: orderRow });
	}

	if (orderRow.status === 'CANCELLED') {
		return json(
			{ error: 'Conflict', message: 'This checkout session expired or was cancelled.' },
			{ status: 409 }
		);
	}

	if (orderRow.status === 'CHECKOUT_LOCK' && orderRow.expiresAt && new Date(orderRow.expiresAt).getTime() <= Date.now()) {
		return json(
			{ error: 'Conflict', message: 'Checkout reservation has expired. Please restart checkout.' },
			{ status: 409 }
		);
	}

	// Verify items are still available BEFORE capturing any external payment
	const items = db
		.select()
		.from(orderItems)
		.where(eq(orderItems.orderId, orderRow.id))
		.all();

	for (const item of items) {
		const lst = db
			.select()
			.from(listings)
			.where(eq(listings.inventoryItemId, item.inventoryItemId))
			.get();
		if (lst && lst.status === 'SOLD') {
			return json(
				{ error: 'Conflict', message: `Item "${item.title}" has already been sold.` },
				{ status: 409 }
			);
		}
	}

	const isProd = process.env.NODE_ENV === 'production';
	let verifiedPaymentRef = body.paymentReference?.trim();

	// If a PayPal Order ID is provided, validate binding and capture it with PayPal
	if (body.paypalOrderId) {
		if (orderRow.paymentMethod !== 'PAYPAL') {
			return json(
				{ error: 'BadRequest', message: `Order payment method is ${orderRow.paymentMethod}, not PAYPAL.` },
				{ status: 400 }
			);
		}
		if (orderRow.paymentReference !== `paypal_pending:${body.paypalOrderId}`) {
			return json(
				{ error: 'Conflict', message: 'PayPal order does not match this order\'s active payment session.' },
				{ status: 409 }
			);
		}
		try {
			const capture = await capturePayPalOrder(body.paypalOrderId);
			if (capture.status !== 'COMPLETED' || (capture.captureStatus && capture.captureStatus !== 'COMPLETED')) {
				return json(
					{ error: 'PaymentFailed', message: `PayPal payment was not completed (status: ${capture.captureStatus || capture.status}).` },
					{ status: 400 }
				);
			}
			if (!capture.referenceId || capture.referenceId !== orderRow.id) {
				return json(
					{ error: 'PaymentFailed', message: 'PayPal capture order reference mismatch.' },
					{ status: 400 }
				);
			}
			if (capture.customId && capture.customId !== orderRow.orderNumber) {
				return json(
					{ error: 'PaymentFailed', message: 'PayPal capture order number mismatch.' },
					{ status: 400 }
				);
			}
			const expectedCurrency = (orderRow.currency || 'GBP').toUpperCase();
			const capturedCurrency = capture.capturedCurrency?.toUpperCase();
			const capturedAmountNum =
				capture.capturedAmount !== undefined ? Number.parseFloat(capture.capturedAmount) : NaN;
			if (
				!capturedCurrency ||
				capturedCurrency !== expectedCurrency ||
				!Number.isFinite(capturedAmountNum) ||
				Math.abs(capturedAmountNum - orderRow.totalAmount) > 0.01
			) {
				return json(
					{ error: 'PaymentFailed', message: 'PayPal captured amount or currency does not match order total.' },
					{ status: 400 }
				);
			}
			verifiedPaymentRef = capture.paymentReference;
		} catch (err: any) {
			console.error('[PayPal capture error]', err);
			return json(
				{
					error: 'PaymentFailed',
					message: 'Unable to capture PayPal payment at this time. Please try again or contact support.'
				},
				{ status: 502 }
			);
		}
	} else if (isProd) {
		if (body.simulatedDevPayment) {
			return json(
				{ error: 'Forbidden', message: 'Simulated payments are disabled in production.' },
				{ status: 403 }
			);
		}
		if (!auth.valid) {
			return json(
				{
					error: 'Forbidden',
					message: 'In production, online payment confirmation must be processed via authorized payment gateway webhook.'
				},
				{ status: 403 }
			);
		}
	}

	const paymentRef =
		verifiedPaymentRef ||
		body.paymentReference?.trim() ||
		`${orderRow.paymentMethod.toLowerCase()}_${createUlid().slice(0, 12)}`;

	try {
		const updatedOrder = await finalizePaidOrder(db, {
			orderRow,
			items,
			paymentRef,
			logConflictAsPayPal: Boolean(body.paypalOrderId)
		});
		return json({
			success: true,
			order: updatedOrder
		});
	} catch (err) {
		if (err instanceof OrderConflictError) {
			return json({ error: 'Conflict', message: err.message }, { status: 409 });
		}
		throw err;
	}
};
