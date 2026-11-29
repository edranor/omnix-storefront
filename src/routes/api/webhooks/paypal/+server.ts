// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { json, type RequestHandler } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { listings, orderItems, orders } from '$lib/server/db/schema';
import { finalizePaidOrder, OrderConflictError } from '$lib/server/orders/orderService';
import {
	capturePayPalOrder,
	isPayPalWebhookConfigured,
	verifyPayPalWebhookSignature
} from '$lib/server/paypal';
import { SlidingWindowRateLimiter } from '$lib/server/utils/rateLimiter';

const webhookRateLimiter = new SlidingWindowRateLimiter({
	pruneThreshold: 1000,
	maxEntries: 5000
});

function amountsMatch(
	capturedAmountRaw: string | undefined,
	capturedCurrencyRaw: string | undefined,
	orderRow: typeof orders.$inferSelect
): boolean {
	const expectedCurrency = (orderRow.currency || 'GBP').toUpperCase();
	const capturedCurrency = capturedCurrencyRaw?.trim().toUpperCase();
	const capturedAmount =
		capturedAmountRaw !== undefined ? Number.parseFloat(capturedAmountRaw) : Number.NaN;
	return Boolean(
		capturedCurrency &&
			capturedCurrency === expectedCurrency &&
			Number.isFinite(capturedAmount) &&
			Math.abs(capturedAmount - orderRow.totalAmount) <= 0.01
	);
}

function findPayPalOrder(
	db: ReturnType<typeof getDb>,
	params: {
		paymentRef?: string;
		paypalOrderId?: string;
		referenceId?: string;
		customId?: string;
	}
): typeof orders.$inferSelect | undefined {
	if (params.paymentRef) {
		const byRef = db
			.select()
			.from(orders)
			.where(eq(orders.paymentReference, params.paymentRef))
			.get();
		if (byRef && byRef.paymentMethod === 'PAYPAL') return byRef;
	}

	if (params.paypalOrderId) {
		const byPending = db
			.select()
			.from(orders)
			.where(eq(orders.paymentReference, `paypal_pending:${params.paypalOrderId}`))
			.get();
		if (byPending && byPending.paymentMethod === 'PAYPAL') return byPending;
	}

	if (params.referenceId) {
		const byId = db.select().from(orders).where(eq(orders.id, params.referenceId)).get();
		if (byId && byId.paymentMethod === 'PAYPAL') return byId;
	}

	if (params.customId) {
		const byNum = db
			.select()
			.from(orders)
			.where(eq(orders.orderNumber, params.customId))
			.get();
		if (byNum && byNum.paymentMethod === 'PAYPAL') return byNum;
	}

	return undefined;
}

export const POST: RequestHandler = async ({ request, getClientAddress }) => {
	let clientIp = 'unknown';
	try {
		clientIp = getClientAddress();
	} catch {}

	if (!webhookRateLimiter.check(`paypal_webhook_ip:${clientIp}`, 120, 60 * 1000)) {
		return json({ error: 'Too Many Requests', message: 'Rate limit exceeded.' }, { status: 429 });
	}

	if (!isPayPalWebhookConfigured()) {
		return json(
			{ error: 'Service Unavailable', message: 'PayPal webhook verification is not configured.' },
			{ status: 503 }
		);
	}

	let eventBody: Record<string, any>;
	try {
		eventBody = (await request.json()) as Record<string, any>;
	} catch {
		return json({ error: 'Bad Request', message: 'Invalid JSON payload.' }, { status: 400 });
	}

	if (!eventBody || typeof eventBody !== 'object' || typeof eventBody.event_type !== 'string') {
		return json({ error: 'Bad Request', message: 'Missing PayPal event_type.' }, { status: 400 });
	}

	try {
		const verified = await verifyPayPalWebhookSignature({
			headers: request.headers,
			webhookEvent: eventBody
		});
		if (!verified) {
			return json(
				{ error: 'Unauthorized', message: 'Invalid PayPal webhook signature.' },
				{ status: 401 }
			);
		}
	} catch (err) {
		console.error('[PayPal webhook verification error]', err);
		return json(
			{ error: 'Bad Gateway', message: 'Unable to verify PayPal webhook signature.' },
			{ status: 502 }
		);
	}

	const eventType = eventBody.event_type;
	const resource = (eventBody.resource && typeof eventBody.resource === 'object'
		? eventBody.resource
		: {}) as Record<string, any>;
	const db = getDb();

	if (eventType === 'CHECKOUT.ORDER.APPROVED') {
		const paypalOrderId = typeof resource.id === 'string' ? resource.id.trim() : '';
		const firstUnit = Array.isArray(resource.purchase_units) ? resource.purchase_units[0] : undefined;
		const referenceId =
			typeof firstUnit?.reference_id === 'string' ? firstUnit.reference_id.trim() : undefined;
		const customId =
			typeof firstUnit?.custom_id === 'string' ? firstUnit.custom_id.trim() : undefined;

		if (!paypalOrderId) {
			return json({ received: true, status: 'missing_paypal_order_id' });
		}

		const orderRow = findPayPalOrder(db, { paypalOrderId, referenceId, customId });
		if (!orderRow) {
			return json({ received: true, status: 'order_not_found' });
		}
		if (orderRow.status === 'PAID' || orderRow.status === 'DISPATCHED') {
			return json({ received: true, status: 'already_paid', orderNumber: orderRow.orderNumber });
		}
		if (orderRow.status !== 'CHECKOUT_LOCK') {
			return json({ received: true, status: 'order_not_capturable', orderStatus: orderRow.status });
		}
		if (orderRow.expiresAt && new Date(orderRow.expiresAt).getTime() <= Date.now()) {
			return json({ received: true, status: 'checkout_lock_expired' });
		}
		if (orderRow.paymentReference !== `paypal_pending:${paypalOrderId}`) {
			return json({ received: true, status: 'payment_session_mismatch' });
		}

		const items = db
			.select()
			.from(orderItems)
			.where(eq(orderItems.orderId, orderRow.id))
			.all();

		for (const item of items) {
			const lst = db
				.select({ status: listings.status })
				.from(listings)
				.where(eq(listings.inventoryItemId, item.inventoryItemId))
				.get();
			if (lst && lst.status === 'SOLD') {
				console.warn(
					`[PayPal Webhook] Skipping capture for approved PayPal order ${paypalOrderId} (order ${orderRow.orderNumber}) because item "${item.title}" is already SOLD.`
				);
				return json({ received: true, status: 'conflict_not_captured' });
			}
		}

		let capture;
		try {
			capture = await capturePayPalOrder(paypalOrderId);
		} catch (err) {
			// If the browser already captured concurrently, re-check order state before failing
			const refreshed = db.select().from(orders).where(eq(orders.id, orderRow.id)).get();
			if (refreshed && (refreshed.status === 'PAID' || refreshed.status === 'DISPATCHED')) {
				return json({ received: true, status: 'already_paid', orderNumber: refreshed.orderNumber });
			}
			console.error('[PayPal webhook capture error]', err);
			return json(
				{ error: 'Bad Gateway', message: 'Failed to capture approved PayPal order.' },
				{ status: 502 }
			);
		}

		if (
			capture.status !== 'COMPLETED' ||
			(capture.captureStatus && capture.captureStatus !== 'COMPLETED') ||
			capture.referenceId !== orderRow.id ||
			(capture.customId && capture.customId !== orderRow.orderNumber) ||
			!amountsMatch(capture.capturedAmount, capture.capturedCurrency, orderRow)
		) {
			console.error(
				`[PayPal Webhook] Capture validation failed for order ${orderRow.orderNumber} (PayPal order ${paypalOrderId}).`
			);
			return json({ received: true, status: 'capture_validation_failed' });
		}

		try {
			await finalizePaidOrder(db, {
				orderRow,
				items,
				paymentRef: capture.paymentReference,
				logConflictAsPayPal: true
			});
			return json({
				received: true,
				status: 'captured_and_paid',
				orderNumber: orderRow.orderNumber
			});
		} catch (err) {
			if (err instanceof OrderConflictError) {
				const refreshed = db.select().from(orders).where(eq(orders.id, orderRow.id)).get();
				if (refreshed && (refreshed.status === 'PAID' || refreshed.status === 'DISPATCHED')) {
					return json({
						received: true,
						status: 'already_paid',
						orderNumber: refreshed.orderNumber
					});
				}
				return json({ received: true, status: 'conflict_logged' });
			}
			throw err;
		}
	}

	if (eventType === 'PAYMENT.CAPTURE.COMPLETED') {
		const captureId = typeof resource.id === 'string' ? resource.id.trim() : '';
		const paypalOrderId =
			typeof resource.supplementary_data?.related_ids?.order_id === 'string'
				? resource.supplementary_data.related_ids.order_id.trim()
				: undefined;
		const customId =
			typeof resource.custom_id === 'string' ? resource.custom_id.trim() : undefined;
		const capturedAmount =
			typeof resource.amount?.value === 'string' ? resource.amount.value : undefined;
		const capturedCurrency =
			typeof resource.amount?.currency_code === 'string'
				? resource.amount.currency_code
				: undefined;

		if (!captureId) {
			return json({ received: true, status: 'missing_capture_id' });
		}
		if (
			typeof resource.status === 'string' &&
			resource.status.trim().toUpperCase() !== 'COMPLETED'
		) {
			return json({ received: true, status: 'capture_not_completed' });
		}

		const paymentRef = `paypal_${captureId}`;
		const orderRow = findPayPalOrder(db, { paymentRef, paypalOrderId, customId });
		if (!orderRow) {
			return json({ received: true, status: 'order_not_found' });
		}
		if (orderRow.status === 'PAID' || orderRow.status === 'DISPATCHED') {
			return json({ received: true, status: 'already_paid', orderNumber: orderRow.orderNumber });
		}
		if (!amountsMatch(capturedAmount, capturedCurrency, orderRow)) {
			console.error(
				`[PayPal Webhook] Capture amount/currency mismatch for order ${orderRow.orderNumber} (capture ${captureId}).`
			);
			return json({ received: true, status: 'amount_mismatch' });
		}

		try {
			await finalizePaidOrder(db, {
				orderRow,
				paymentRef,
				logConflictAsPayPal: true
			});
			return json({
				received: true,
				status: 'reconciled_paid',
				orderNumber: orderRow.orderNumber
			});
		} catch (err) {
			if (err instanceof OrderConflictError) {
				const refreshed = db.select().from(orders).where(eq(orders.id, orderRow.id)).get();
				if (refreshed && (refreshed.status === 'PAID' || refreshed.status === 'DISPATCHED')) {
					return json({
						received: true,
						status: 'already_paid',
						orderNumber: refreshed.orderNumber
					});
				}
				return json({ received: true, status: 'conflict_logged' });
			}
			throw err;
		}
	}

	return json({ received: true, ignored: true, eventType });
};
