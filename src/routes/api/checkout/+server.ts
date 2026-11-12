import { json, type RequestHandler } from '@sveltejs/kit';
import { and, count, eq, like, or } from 'drizzle-orm';
import { expireStaleCheckoutLocks } from '$lib/server/auth/customerAuth';
import { DEFAULT_PAYMENT_METHODS, getDb, getStorefrontConfigPayload } from '$lib/server/db';
import {
	customerAddresses,
	customers,
	listings,
	orderItems,
	orders,
	syncEvents
} from '$lib/server/db/schema';
import { interpolateEmailTemplate, sendTransactionalEmail } from '$lib/server/email';
import { clearCheckoutPresence } from '$lib/server/metrics';
import { pluginRegistry } from '$lib/server/plugins/PluginRegistry';
import { notifyBackofficeSync } from '$lib/server/syncStream';
import { createUlid } from '$lib/server/utils/ulid';
import { formatNumismaticTitle } from '$lib/utils/numismatics';

function generateOrderNumber(db: ReturnType<typeof getDb>): string {
	const year = new Date().getUTCFullYear();
	const prefix = `ORD-${year}-`;
	const matchingOrders = db
		.select({ orderNumber: orders.orderNumber })
		.from(orders)
		.where(like(orders.orderNumber, `${prefix}%`))
		.all();

	let maxSeq = 0;
	for (const row of matchingOrders) {
		const seqPart = row.orderNumber.slice(prefix.length);
		const num = parseInt(seqPart, 10);
		if (!isNaN(num) && num > maxSeq) {
			maxSeq = num;
		}
	}

	return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

export const POST: RequestHandler = async ({ request, locals }) => {
	expireStaleCheckoutLocks();

	if (!locals.customer) {
		return json(
			{ error: 'Unauthorized', message: 'Please sign in to your account before checking out.' },
			{ status: 401 }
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

	if (paymentMethod === 'STRIPE' && !paymentMethodsConfig.enableStripe) {
		return json(
			{ error: 'Bad Request', message: 'Card (Stripe) checkout is not currently enabled.' },
			{ status: 400 }
		);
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
					message:
						'Pay by Invoice requires approval on your customer account. Please pay via PayPal/Stripe or request Invoice Approval from your account.'
				},
				{ status: 403 }
			);
		}
	}

	// Resolve delivery address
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

	// Enforce 1 active CHECKOUT_LOCK per customer: release any existing CHECKOUT_LOCK by this customer first
	const now = new Date();
	const nowIso = now.toISOString();
	const existingLocks = db
		.select()
		.from(orders)
		.where(
			and(
				eq(orders.customerId, customerRow.id),
				eq(orders.status, 'CHECKOUT_LOCK')
			)
		)
		.all();

	for (const prevLock of existingLocks) {
		const prevItems = db
			.select()
			.from(orderItems)
			.where(eq(orderItems.orderId, prevLock.id))
			.all();
		for (const pi of prevItems) {
			db.update(listings)
				.set({ status: 'ACTIVE', updatedAt: nowIso })
				.where(
					and(
						eq(listings.inventoryItemId, pi.inventoryItemId),
						eq(listings.status, 'RESERVED')
					)
				)
				.run();
		}
		db.update(orders)
			.set({ status: 'CANCELLED', updatedAt: nowIso })
			.where(eq(orders.id, prevLock.id))
			.run();
	}

	// Server-side validation of listings and authoritative price calculation
	const resolvedListings: Array<{
		listingId: string;
		inventoryItemId: string;
		sku: string | null;
		title: string;
		price: number;
		currency: string;
		primaryImageHash: string | null;
	}> = [];

	let subtotalAmount = 0;

	for (const targetId of rawItemIds) {
		const row = db
			.select()
			.from(listings)
			.where(or(eq(listings.inventoryItemId, targetId), eq(listings.id, targetId)))
			.get();

		if (!row) {
			return json(
				{ error: 'Not Found', message: `Listing "${targetId}" is no longer available.` },
				{ status: 404 }
			);
		}
		if (row.status === 'SOLD' || row.status === 'RESERVED') {
			return json(
				{
					error: 'Conflict',
					message:
						row.status === 'SOLD'
							? `One or more items in your basket have already been sold.`
							: `One or more items in your basket are currently reserved by another user.`
				},
				{ status: 409 }
			);
		}

		let title = row.sku || row.inventoryItemId;
		let primaryImageHash: string | null = null;
		try {
			const parsedItem = JSON.parse(row.itemJson);
			if (parsedItem.title) title = formatNumismaticTitle(parsedItem.title) || parsedItem.title;
			if (Array.isArray(parsedItem.imageHashes) && parsedItem.imageHashes[0]?.hash) {
				primaryImageHash = parsedItem.imageHashes[0].hash;
			}
		} catch {}

		resolvedListings.push({
			listingId: row.id,
			inventoryItemId: row.inventoryItemId,
			sku: row.sku ?? null,
			title,
			price: Number(row.askingPrice),
			currency: row.currency || 'GBP',
			primaryImageHash
		});
		subtotalAmount += Number(row.askingPrice);
	}

	subtotalAmount = Number(subtotalAmount.toFixed(2));
	const currency = resolvedListings[0]?.currency || 'GBP';
	const { plugin: shippingPlugin, config: shippingPluginConfig } =
		pluginRegistry.getActiveShippingPlugin(db);
	const minBundleValue = shippingPlugin.getMinimumBundleValue(shippingPluginConfig);
	if (minBundleValue > 0 && subtotalAmount + 0.001 < minBundleValue) {
		return json(
			{
				error: 'Bad Request',
				message: `Basket subtotal (£${subtotalAmount.toFixed(2)}) is below the minimum order value of £${minBundleValue.toFixed(2)}.`
			},
			{ status: 400 }
		);
	}

	// Server-side shipping option lookup via active ShippingPlugin
	const shippingOptions = await shippingPlugin.getShippingOptions(
		{
			items: resolvedListings.map((l) => ({
				inventoryItemId: l.inventoryItemId,
				price: l.price
			})),
			subtotal: subtotalAmount,
			shippingAddress,
			currency
		},
		shippingPluginConfig
	);
	const requestedOptId = (body.shippingOptionId || '').trim();
	const matchedShipping =
		shippingOptions.find((o) => o.id === requestedOptId || o.label === requestedOptId) ||
		shippingOptions[0] || {
			id: 'uk_1st',
			label: 'Royal Mail 1st Class (UK only)',
			amount: config.shippingRates.ukRate ?? 1.25
		};

	const shippingAmount = Number(matchedShipping.amount.toFixed(2));

	// Server-side tax calculation via active TaxPlugin (defaults to NoopTaxPlugin -> 0.00)
	const { plugin: taxPlugin, config: taxPluginConfig } = pluginRegistry.getActiveTaxPlugin(db);
	const taxResult = await taxPlugin.calculateTax(
		{
			items: resolvedListings.map((l) => ({
				inventoryItemId: l.inventoryItemId,
				sku: l.sku,
				title: l.title,
				price: l.price
			})),
			subtotal: subtotalAmount,
			shippingAmount,
			shippingAddress,
			currency
		},
		taxPluginConfig
	);
	const taxAmount = Number(taxResult.taxAmount.toFixed(2));
	const taxLabel = taxResult.taxLabel || 'Exempt';
	const totalAmount = Number((subtotalAmount + shippingAmount + taxAmount).toFixed(2));

	const orderId = `ord_${createUlid()}`;
	const orderNumber = generateOrderNumber(db);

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

	try {
		db.transaction((tx) => {
			for (const item of resolvedListings) {
				const current = tx
					.select()
					.from(listings)
					.where(eq(listings.id, item.listingId))
					.get();
				if (!current || current.status === 'SOLD' || current.status === 'RESERVED') {
					throw new Error('CONFLICT_LISTING_UNAVAILABLE');
				}
			}

			tx.insert(orders)
				.values({
					id: orderId,
					orderNumber,
					customerId: customerRow.id,
					customerEmail: customerRow.email,
					customerName: customerRow.name,
					status: orderStatus,
					paymentMethod,
					paymentReference: null,
					subtotalAmount,
					shippingOptionId: matchedShipping.id,
					shippingLabel: matchedShipping.label,
					shippingAmount,
					taxAmount,
					taxLabel,
					totalAmount,
					currency,
					shippingAddressJson: JSON.stringify(shippingAddress),
					customerNote: body.customerNote?.trim() || null,
					invoiceSentAt: null,
					paidAt: null,
					dispatchedAt: null,
					trackingNumber: null,
					expiresAt: lockExpiresAt,
					createdAt: nowIso,
					updatedAt: nowIso
				})
				.run();

			for (const item of resolvedListings) {
				tx.insert(orderItems)
					.values({
						id: `ori_${createUlid()}`,
						orderId,
						inventoryItemId: item.inventoryItemId,
						listingId: item.listingId,
						sku: item.sku,
						title: item.title,
						price: item.price,
						currency: item.currency,
						primaryImageHash: item.primaryImageHash
					})
					.run();

				if (!inAbandonmentCooldown) {
					tx.update(listings)
						.set({ status: 'RESERVED', updatedAt: nowIso })
						.where(eq(listings.id, item.listingId))
						.run();
				}
			}

			if (isInvoiceOrder) {
				// Emit sync event for Backoffice immediately for Invoice orders
				const eventId = `evt_${createUlid()}`;
				tx.insert(syncEvents)
					.values({
						eventId,
						timestamp: nowIso,
						type: 'INQUIRY_RECEIVED',
						inventoryItemId: resolvedListings[0].inventoryItemId,
						channel: 'showcase',
						externalListingId: resolvedListings[0].listingId,
						payloadJson: JSON.stringify({
							inquiryDetails: {
								orderId,
								orderNumber,
								customerId: customerRow.id,
								senderName: customerRow.name,
								senderEmail: customerRow.email,
								message:
									body.customerNote?.trim() ||
									`Invoice Order ${orderNumber} (${resolvedListings.length} item(s)). Shipping: ${matchedShipping.label} (£${shippingAmount.toFixed(2)}). Total: £${totalAmount.toFixed(2)}.`,
								termsAccepted: true,
								inquiryType: 'PURCHASE',
								shippingZone: matchedShipping.id,
								agreedPrice: subtotalAmount,
								postageAmount: shippingAmount,
								taxAmount,
								taxLabel,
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
					.run();
			}
		});
	} catch (err: any) {
		console.error('[Checkout Error]', err);
		if (err?.message === 'CONFLICT_LISTING_UNAVAILABLE') {
			return json(
				{
					error: 'Conflict',
					message: 'One or more items in your basket have just been reserved or purchased by another user.'
				},
				{ status: 409 }
			);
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
		const placeholders = {
			storeName: config.branding.storeName,
			orderNumber,
			customerName: customerRow.name,
			itemCount: resolvedListings.length,
			taxAmount: taxAmount.toFixed(2),
			taxLabel,
			totalAmount: totalAmount.toFixed(2)
		};
		const subTpl = config.emailTemplates?.invoiceSubject || `${config.branding.storeName} — Invoice Order Received (${orderNumber})`;
		const bodyTpl = config.emailTemplates?.invoiceBody || `Hello ${customerRow.name},\n\nThank you for your order ${orderNumber} (${resolvedListings.length} item(s), Total: £${totalAmount.toFixed(2)}).\n\nYour items are reserved while we prepare and send your invoice.\n\nBest regards,\n${config.branding.storeName}`;
		await sendTransactionalEmail({
			to: customerRow.email,
			subject: interpolateEmailTemplate(subTpl, placeholders),
			text: interpolateEmailTemplate(bodyTpl, placeholders)
		});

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
				subtotalAmount,
				shippingAmount,
				taxAmount,
				taxLabel,
				totalAmount,
				currency,
				expiresAt: lockExpiresAt
			},
			requiresOnlinePayment: !isInvoiceOrder
		},
		{ status: 201 }
	);
};
