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

export const POST: RequestHandler = async ({ request, locals }) => {
	const auth = verifyBearerToken(request);
	const hasCustomer = Boolean(locals.customer);

	if (!hasCustomer && !auth.valid) {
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

	const isProd = process.env.NODE_ENV === 'production';
	let verifiedPaymentRef = body.paymentReference?.trim();

	// If a PayPal Order ID is provided, verify and capture it with PayPal
	if (body.paypalOrderId) {
		try {
			const capture = await capturePayPalOrder(body.paypalOrderId);
			if (capture.status !== 'COMPLETED') {
				return json(
					{ error: 'PaymentFailed', message: `PayPal payment was not completed (status: ${capture.status}).` },
					{ status: 400 }
				);
			}
			verifiedPaymentRef = capture.paymentReference;
		} catch (err: any) {
			console.error('[PayPal capture error]', err);
			return json(
				{ error: 'PaymentFailed', message: err.message || 'Failed to capture PayPal payment.' },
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
		const auth = verifyBearerToken(request);
		if (!auth.valid && !process.env.ALLOW_UNVERIFIED_PRODUCTION_PAYMENTS) {
			return json(
				{
					error: 'Forbidden',
					message: 'In production, online payment confirmation must be processed via authorized payment gateway webhook.'
				},
				{ status: 403 }
			);
		}
	}

	// Verify items are still available if the order was subject to abandonment cooldown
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

	const nowIso = new Date().toISOString();
	const paymentRef =
		verifiedPaymentRef ||
		body.paymentReference?.trim() ||
		`${orderRow.paymentMethod.toLowerCase()}_${createUlid().slice(0, 12)}`;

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

	db.transaction((tx) => {
		tx.update(orders)
			.set({
				status: 'PAID',
				paymentReference: paymentRef,
				paidAt: nowIso,
				expiresAt: null,
				updatedAt: nowIso
			})
			.where(eq(orders.id, orderRow.id))
			.run();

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
