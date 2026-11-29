// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { json, type RequestHandler } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { expireStaleCheckoutLocks } from '$lib/server/auth/customerAuth';
import { DEFAULT_PAYMENT_METHODS, getDb, getStorefrontConfigPayload } from '$lib/server/db';
import { customerAddresses, customers } from '$lib/server/db/schema';
import { sendCommercialInvoiceEmail } from '$lib/server/invoicing';
import { clearCheckoutPresence } from '$lib/server/metrics';
import {
	calculateOrderPricing,
	createOrderAtomically,
	OrderConflictError,
	OrderNotFoundError,
	OrderValidationError,
	resolveAndValidateActiveListings
} from '$lib/server/orders/orderService';
import { notifyBackofficeSync } from '$lib/server/syncStream';
import { SlidingWindowRateLimiter } from '$lib/server/utils/rateLimiter';
import { createUlid } from '$lib/server/utils/ulid';
import { formatInvoiceApprovalRequiredMessage } from '$lib/utils/checkoutState';

const checkoutRateLimiter = new SlidingWindowRateLimiter({
	pruneThreshold: 1000,
	maxEntries: 5000
});

export const POST: RequestHandler = async ({ request, locals, getClientAddress }) => {
	expireStaleCheckoutLocks();

	if (!locals.customer) {
		return json(
			{ error: 'Unauthorized', message: 'Please sign in to your account before checking out.' },
			{ status: 401 }
		);
	}

	let clientIp = 'unknown';
	try {
		clientIp = getClientAddress();
	} catch {}

	if (
		!checkoutRateLimiter.check(`checkout_customer:${locals.customer.id}`, 10, 15 * 60 * 1000) ||
		!checkoutRateLimiter.check(`checkout_ip:${clientIp}`, 20, 15 * 60 * 1000)
	) {
		return json(
			{
				error: 'Too Many Requests',
				message: 'Too many checkout attempts. Please wait a few minutes before trying again.'
			},
			{ status: 429 }
		);
	}

	const db = getDb();
	const customerRow = db
		.select()
		.from(customers)
		.where(eq(customers.id, locals.customer.id))
		.get();

	if (!customerRow || customerRow.status === 'BLOCKED') {
		return json(
			{ error: 'Forbidden', message: 'Your account is not permitted to place orders.' },
			{ status: 403 }
		);
	}

	if (!customerRow.emailVerified) {
		return json(
			{
				error: 'Forbidden',
				message: 'Please verify your email address with your 6-digit code before placing an order.'
			},
			{ status: 403 }
		);
	}

	let body: {
		inventoryItemIds?: string[];
		addressId?: string;
		newAddress?: {
			recipientName?: string;
			line1?: string;
			line2?: string;
			city?: string;
			county?: string;
			postcode?: string;
			countryCode?: string;
			countryName?: string;
			saveToAccount?: boolean;
		};
		shippingOptionId?: string;
		paymentMethod?: 'STRIPE' | 'PAYPAL' | 'INVOICE';
		customerNote?: string;
		termsAccepted?: boolean;
	};

	try {
		body = await request.json();
	} catch {
		return json({ error: 'Bad Request', message: 'Invalid JSON request body.' }, { status: 400 });
	}

	const config = getStorefrontConfigPayload(db);
	if (config.termsPage.requireTermsAcknowledgementOnInquiry && !body.termsAccepted) {
		return json(
			{
				error: 'Bad Request',
				message: 'Please acknowledge and accept the Terms & Conditions to complete your order.'
			},
			{ status: 400 }
		);
	}

	const rawItemIds = Array.isArray(body.inventoryItemIds)
		? Array.from(new Set(body.inventoryItemIds.map((id) => String(id).trim()).filter(Boolean)))
		: [];

	if (rawItemIds.length === 0) {
		return json(
			{ error: 'Bad Request', message: 'Your basket is empty.' },
			{ status: 400 }
		);
	}

	const paymentMethodsConfig = config.paymentMethods ?? DEFAULT_PAYMENT_METHODS;
	const paymentMethod = body.paymentMethod;
	if (!paymentMethod || !['STRIPE', 'PAYPAL', 'INVOICE'].includes(paymentMethod)) {
		return json(
			{ error: 'Bad Request', message: 'Please select a valid payment method.' },
			{ status: 400 }
		);
	}

	if (paymentMethod === 'STRIPE') {
		if (process.env.NODE_ENV === 'production' || !paymentMethodsConfig.enableStripe) {
			return json(
				{ error: 'Bad Request', message: 'Card (Stripe) checkout is not currently enabled.' },
				{ status: 400 }
			);
		}
	}
	if (paymentMethod === 'PAYPAL' && !paymentMethodsConfig.enablePaypal) {
		return json(
			{ error: 'Bad Request', message: 'PayPal checkout is not currently enabled.' },
			{ status: 400 }
		);
	}
	if (paymentMethod === 'INVOICE') {
		if (!paymentMethodsConfig.enableInvoice) {
			return json(
				{ error: 'Bad Request', message: 'Pay by Invoice is not currently enabled on this store.' },
				{ status: 400 }
			);
		}
		if (!customerRow.invoiceApproved) {
			return json(
				{
					error: 'Forbidden',
					message: formatInvoiceApprovalRequiredMessage({
						...paymentMethodsConfig,
						enableStripe: process.env.NODE_ENV === 'production' ? false : paymentMethodsConfig.enableStripe
					})
				},
				{ status: 403 }
			);
		}
	}

	let shippingAddress: {
		recipientName: string;
		line1: string;
		line2: string | null;
		city: string;
		county: string | null;
		postcode: string;
		countryCode: string;
		countryName: string;
	} | null = null;

	if (body.addressId) {
		const savedAddr = db
			.select()
			.from(customerAddresses)
			.where(
				and(
					eq(customerAddresses.id, body.addressId),
					eq(customerAddresses.customerId, customerRow.id)
				)
			)
			.get();
		if (savedAddr) {
			shippingAddress = {
				recipientName: savedAddr.recipientName,
				line1: savedAddr.line1,
				line2: savedAddr.line2,
				city: savedAddr.city,
				county: savedAddr.county,
				postcode: savedAddr.postcode,
				countryCode: savedAddr.countryCode,
				countryName: savedAddr.countryName
			};
		}
	} else if (body.newAddress) {
		const na = body.newAddress;
		const recipientName = (na.recipientName || customerRow.name).trim();
		const line1 = (na.line1 || '').trim();
		const line2 = (na.line2 || '').trim() || null;
		const city = (na.city || '').trim();
		const county = (na.county || '').trim() || null;
		const postcode = (na.postcode || '').trim();
		const countryCode = (na.countryCode || 'GB').trim().toUpperCase();
		const countryName = (na.countryName || 'United Kingdom').trim();

		if (recipientName && line1 && city && postcode && countryName) {
			shippingAddress = {
				recipientName,
				line1,
				line2,
				city,
				county,
				postcode,
				countryCode,
				countryName
			};

			if (na.saveToAccount !== false) {
				const now = new Date().toISOString();
				const existingAddrs = db
					.select()
					.from(customerAddresses)
					.where(eq(customerAddresses.customerId, customerRow.id))
					.all();
				db.insert(customerAddresses)
					.values({
						id: `adr_${createUlid()}`,
						customerId: customerRow.id,
						label: 'Delivery Address',
						...shippingAddress,
						isDefault: existingAddrs.length === 0,
						createdAt: now,
						updatedAt: now
					})
					.run();
			}
		}
	}

	if (!shippingAddress) {
		return json(
			{
				error: 'Bad Request',
				message: 'Please select or enter a complete delivery address.'
			},
			{ status: 400 }
		);
	}

	const now = new Date();
	const nowIso = now.toISOString();

	let resolvedListings;
	let subtotalAmount;
	let currency;
	let pricing;
	try {
		const resolved = resolveAndValidateActiveListings(db, rawItemIds, {
			allowReservedByCustomerId: customerRow.id
		});
		resolvedListings = resolved.resolvedListings;
		subtotalAmount = resolved.subtotalAmount;
		currency = resolved.currency;
		pricing = await calculateOrderPricing(db, config, {
			resolvedListings,
			subtotalAmount,
			currency,
			shippingAddress,
			requestedShippingOptionId: body.shippingOptionId,
			requireValidShippingOption: true
		});
	} catch (err) {
		if (err instanceof OrderNotFoundError) {
			return json({ error: 'Not Found', message: err.message }, { status: 404 });
		}
		if (err instanceof OrderConflictError) {
			return json({ error: 'Conflict', message: err.message }, { status: 409 });
		}
		if (err instanceof OrderValidationError) {
			return json({ error: 'Bad Request', message: err.message }, { status: 400 });
		}
		throw err;
	}

	const orderId = `ord_${createUlid()}`;
	const isInvoiceOrder = paymentMethod === 'INVOICE';
	const orderStatus = isInvoiceOrder ? 'AWAITING_PAYMENT' : 'CHECKOUT_LOCK';
	const lockExpiresAt = isInvoiceOrder
		? new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString()
		: new Date(now.getTime() + 20 * 60 * 1000).toISOString();

	// Check abandonment cooldown: if customer abandoned >= 3 locks in last 24h, do not lock inventory during CHECKOUT_LOCK
	const recentAbandonmentWindow = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
	const inAbandonmentCooldown =
		!isInvoiceOrder &&
		(customerRow.abandonedLocksCount || 0) >= 3 &&
		Boolean(customerRow.lastAbandonedLockAt && customerRow.lastAbandonedLockAt > recentAbandonmentWindow);

	const formattedAddress = [
		shippingAddress.recipientName,
		shippingAddress.line1,
		shippingAddress.line2,
		shippingAddress.city,
		shippingAddress.county,
		shippingAddress.postcode,
		shippingAddress.countryName
	]
		.filter(Boolean)
		.join(', ');

	let orderNumber: string;
	try {
		const created = await createOrderAtomically(db, {
			orderId,
			customerId: customerRow.id,
			customerEmail: customerRow.email,
			customerName: customerRow.name,
			orderStatus,
			paymentMethod,
			resolvedListings,
			subtotalAmount: pricing.subtotalAmount,
			shippingOptionId: pricing.shippingOptionId,
			shippingLabel: pricing.shippingLabel,
			shippingAmount: pricing.shippingAmount,
			taxAmount: pricing.taxAmount,
			taxLabel: pricing.taxLabel,
			totalAmount: pricing.totalAmount,
			currency: pricing.currency,
			shippingAddressJson: JSON.stringify(shippingAddress),
			customerNote: body.customerNote?.trim() || null,
			invoiceSentAt: isInvoiceOrder ? nowIso : null,
			expiresAt: lockExpiresAt,
			nowIso,
			skipListingReservation: inAbandonmentCooldown,
			releaseCustomerCheckoutLocks: true,
			syncEvent: isInvoiceOrder
				? (generatedOrderNumber) => ({
						eventId: `evt_${createUlid()}`,
						type: 'INQUIRY_RECEIVED',
						inventoryItemId: resolvedListings[0].inventoryItemId,
						externalListingId: resolvedListings[0].listingId,
						payloadJson: JSON.stringify({
							inquiryDetails: {
								orderId,
								orderNumber: generatedOrderNumber,
								customerId: customerRow.id,
								senderName: customerRow.name,
								senderEmail: customerRow.email,
								message:
									body.customerNote?.trim() ||
									`Invoice Order ${generatedOrderNumber} (${resolvedListings.length} item(s)). Shipping: ${pricing.shippingLabel} (£${pricing.shippingAmount.toFixed(2)}). Total: £${pricing.totalAmount.toFixed(2)}.`,
								termsAccepted: true,
								inquiryType: 'PURCHASE',
								shippingZone: pricing.shippingOptionId,
								agreedPrice: pricing.subtotalAmount,
								postageAmount: pricing.shippingAmount,
								taxAmount: pricing.taxAmount,
								taxLabel: pricing.taxLabel,
								paymentMethod: 'Invoice',
								postalAddress: formattedAddress,
								holdDurationDays: 7,
								reservedUntil: lockExpiresAt,
								bundleItems: resolvedListings.map((l) => ({
									inventoryItemId: l.inventoryItemId,
									title: l.title,
									askingPrice: l.price
								}))
							}
						})
					})
				: undefined
		});
		orderNumber = created.orderNumber;
	} catch (err: any) {
		console.error('[Checkout Error]', err);
		if (err instanceof OrderConflictError) {
			return json({ error: 'Conflict', message: err.message }, { status: 409 });
		}
		return json(
			{
				error: 'InternalError',
				message: err?.message || 'Failed to process checkout order.'
			},
			{ status: 500 }
		);
	}

	if (isInvoiceOrder) {
		clearCheckoutPresence(customerRow.id);
		try {
			await sendCommercialInvoiceEmail(orderId, db);
		} catch (err) {
			console.error('[Invoice Email Error]', err);
		}
		notifyBackofficeSync('ORDER_CREATED', orderId);
	} else {
		notifyBackofficeSync('ORDER_UPDATED', orderId);
	}

	return json(
		{
			success: true,
			order: {
				id: orderId,
				orderNumber,
				status: orderStatus,
				paymentMethod,
				subtotalAmount: pricing.subtotalAmount,
				shippingAmount: pricing.shippingAmount,
				taxAmount: pricing.taxAmount,
				taxLabel: pricing.taxLabel,
				totalAmount: pricing.totalAmount,
				currency: pricing.currency,
				expiresAt: lockExpiresAt
			},
			requiresOnlinePayment: !isInvoiceOrder
		},
		{ status: 201 }
	);
};
