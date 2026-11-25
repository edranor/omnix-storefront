import { json, type RequestHandler } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { verifyBearerToken } from '$lib/server/auth/apiAuth';
import { getDb, getStorefrontConfigPayload } from '$lib/server/db';
import {
	customers,
	listings,
	orderItems,
	orders,
	syncEvents
} from '$lib/server/db/schema';
import { interpolateEmailTemplate, sendTransactionalEmail } from '$lib/server/email';
import { clearCheckoutPresence } from '$lib/server/metrics';
import { notifyBackofficeSync } from '$lib/server/syncStream';
import { createUlid } from '$lib/server/utils/ulid';
import { formatNumismaticTitle } from '$lib/utils/numismatics';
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

	const nowIso = new Date().toISOString();
	const paymentRef =
		verifiedPaymentRef ||
		body.paymentReference?.trim() ||
		`${orderRow.paymentMethod.toLowerCase()}_${createUlid().slice(0, 12)}`;

	const existingPaymentOrder = db
		.select()
		.from(orders)
		.where(eq(orders.paymentReference, paymentRef))
		.get();
	if (existingPaymentOrder && existingPaymentOrder.id !== orderRow.id) {
		return json(
			{ error: 'Conflict', message: 'Duplicate payment reference.' },
			{ status: 409 }
		);
	}

	let parsedAddress: Record<string, any> = {};
	try {
		parsedAddress = JSON.parse(orderRow.shippingAddressJson);
	} catch {}
	const formattedAddress = [
		parsedAddress.recipientName,
		parsedAddress.line1,
		parsedAddress.line2,
		parsedAddress.city,
		parsedAddress.county,
		parsedAddress.postcode,
		parsedAddress.countryName
	]
		.filter(Boolean)
		.join(', ');

	const eventId = `evt_${createUlid()}`;

	try {
		db.transaction((tx) => {
			for (const item of items) {
				const currentListing = tx
					.select({ status: listings.status })
					.from(listings)
					.where(eq(listings.inventoryItemId, item.inventoryItemId))
					.get();
				if (currentListing && currentListing.status === 'SOLD') {
					throw new Error(`ITEM_ALREADY_SOLD:${item.title}`);
				}
			}

			const updated = tx
				.update(orders)
				.set({
					status: 'PAID',
					paymentReference: paymentRef,
					paidAt: nowIso,
					expiresAt: null,
					updatedAt: nowIso
				})
				.where(and(eq(orders.id, orderRow.id), eq(orders.status, orderRow.status)))
				.run();
			if (updated.changes === 0) {
				throw new Error('ORDER_STATE_CHANGED');
			}

		// Reset customer abandoned lock counter on successful payment if customer exists
		if (orderRow.customerId) {
			tx.update(customers)
				.set({
					abandonedLocksCount: 0,
					updatedAt: nowIso
				})
				.where(eq(customers.id, orderRow.customerId))
				.run();
		}

		for (const item of items) {
			tx.update(listings)
				.set({ status: 'SOLD', updatedAt: nowIso })
				.where(eq(listings.inventoryItemId, item.inventoryItemId))
				.run();
		}

		tx.insert(syncEvents)
			.values({
				eventId,
				timestamp: nowIso,
				type: 'INQUIRY_RECEIVED',
				inventoryItemId: items[0]?.inventoryItemId ?? null,
				channel: 'showcase',
				externalListingId: items[0]?.listingId ?? null,
				payloadJson: JSON.stringify({
					inquiryDetails: {
						orderId: orderRow.id,
						orderNumber: orderRow.orderNumber,
						customerId: orderRow.customerId,
						senderName: orderRow.customerName,
						senderEmail: orderRow.customerEmail,
						message: `Paid Online Order ${orderRow.orderNumber} via ${orderRow.paymentMethod} (Ref: ${paymentRef}). Shipping: ${orderRow.shippingLabel} (£${orderRow.shippingAmount.toFixed(2)}). Total Paid: £${orderRow.totalAmount.toFixed(2)}.`,
						termsAccepted: true,
						inquiryType: 'PURCHASE',
						orderStatus: 'PAID',
						paymentReference: paymentRef,
						shippingZone: orderRow.shippingOptionId,
						agreedPrice: orderRow.subtotalAmount,
						postageAmount: orderRow.shippingAmount,
						taxAmount: orderRow.taxAmount ?? 0,
						taxLabel: orderRow.taxLabel ?? 'Exempt',
						paymentMethod: orderRow.paymentMethod,
						postalAddress: formattedAddress,
						holdDurationDays: 7,
						bundleItems: items.map((i) => ({
							inventoryItemId: i.inventoryItemId,
							title: formatNumismaticTitle(i.title) || i.title,
							askingPrice: i.price
						}))
					}
				})
			})
			.run();
		});
	} catch (err: any) {
		if (err instanceof Error && err.message.startsWith('ITEM_ALREADY_SOLD:')) {
			const soldTitle = err.message.slice('ITEM_ALREADY_SOLD:'.length);
			if (body.paypalOrderId) {
				console.error(
					`[Payment Conflict] PayPal capture ${paymentRef} succeeded for order ${orderRow.id} but item "${soldTitle}" was already SOLD; manual refund required.`
				);
			}
			return json(
				{ error: 'Conflict', message: `Item "${soldTitle}" has already been sold.` },
				{ status: 409 }
			);
		}
		if (err instanceof Error && err.message === 'ORDER_STATE_CHANGED') {
			return json(
				{ error: 'Conflict', message: 'Order status changed concurrently; please refresh.' },
				{ status: 409 }
			);
		}
		if (String(err?.message || '').includes('UNIQUE constraint failed')) {
			return json(
				{ error: 'Conflict', message: 'Duplicate payment reference.' },
				{ status: 409 }
			);
		}
		throw err;
	}

	const config = getStorefrontConfigPayload(db);
	const placeholders = {
		storeName: config.branding.storeName,
		orderNumber: orderRow.orderNumber,
		customerName: orderRow.customerName,
		paymentMethod: orderRow.paymentMethod,
		taxAmount: (orderRow.taxAmount ?? 0).toFixed(2),
		taxLabel: orderRow.taxLabel ?? 'Exempt',
		totalAmount: orderRow.totalAmount.toFixed(2),
		shippingAddress: formattedAddress
	};
	const subTpl = config.emailTemplates?.paymentSubject || `${config.branding.storeName} — Payment Confirmed for Order ${orderRow.orderNumber}`;
	const bodyTpl = config.emailTemplates?.paymentBody || `Hello ${orderRow.customerName},\n\nWe have received your ${orderRow.paymentMethod} payment of £${orderRow.totalAmount.toFixed(2)} for Order ${orderRow.orderNumber}.\n\nYour items are now being prepared for dispatch to:\n${formattedAddress}\n\nBest regards,\n${config.branding.storeName}`;
	await sendTransactionalEmail({
		to: orderRow.customerEmail,
		subject: interpolateEmailTemplate(subTpl, placeholders),
		text: interpolateEmailTemplate(bodyTpl, placeholders)
	});

	if (orderRow.customerId) {
		clearCheckoutPresence(orderRow.customerId);
	}
	notifyBackofficeSync('ORDER_UPDATED', orderRow.id);

	const updatedOrder = db.select().from(orders).where(eq(orders.id, orderRow.id)).get()!;
	return json({
		success: true,
		order: updatedOrder
	});
};
