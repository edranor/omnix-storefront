import { createHash } from 'node:crypto';
import { json, type RequestHandler } from '@sveltejs/kit';
import { and, count, eq, or } from 'drizzle-orm';
import { ShowcaseAdapter } from '$lib/server/adapters/ShowcaseAdapter';
import { DEFAULT_PAYMENT_METHODS, getDb, getStorefrontConfigPayload } from '$lib/server/db';
import { listings, orderItems, orders } from '$lib/server/db/schema';
import { generateOrderNumber } from '$lib/server/invoicing';
import { pluginRegistry } from '$lib/server/plugins/PluginRegistry';
import { notifyBackofficeSync } from '$lib/server/syncStream';
import { createUlid } from '$lib/server/utils/ulid';

const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_REQUESTS_PER_WINDOW = 6;
const ipRequestTimestamps = new Map<string, number[]>();

const BLOCKED_EMAIL_DOMAINS = new Set([
	'mailinator.com',
	'guerrillamail.com',
	'tempmail.com',
	'10minutemail.com',
	'yopmail.com',
	'trashmail.com',
	'sharklasers.com'
]);

function isValidCustomerEmail(email: string): boolean {
	const trimmed = email.trim().toLowerCase();
	if (trimmed.length < 5 || trimmed.length > 254) return false;
	const emailRegex = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
	if (!emailRegex.test(trimmed)) return false;
	const domain = trimmed.split('@')[1] || '';
	const tld = domain.split('.').pop() || '';
	if (tld.length < 2) return false;
	if (BLOCKED_EMAIL_DOMAINS.has(domain)) return false;
	return true;
}

function checkRateLimit(clientKey: string): boolean {
	if (process.env.NODE_ENV === 'test' || process.env.VITEST === 'true') {
		return true;
	}
	const now = Date.now();
	if (ipRequestTimestamps.size > 1000) {
		for (const [key, timestamps] of ipRequestTimestamps.entries()) {
			const valid = timestamps.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
			if (valid.length === 0) {
				ipRequestTimestamps.delete(key);
			} else {
				ipRequestTimestamps.set(key, valid);
			}
		}
	}
	const recent = (ipRequestTimestamps.get(clientKey) || []).filter(
		(ts) => now - ts < RATE_LIMIT_WINDOW_MS
	);
	if (recent.length >= MAX_REQUESTS_PER_WINDOW) {
		ipRequestTimestamps.set(clientKey, recent);
		return false;
	}
	recent.push(now);
	ipRequestTimestamps.set(clientKey, recent);
	return true;
}

export const POST: RequestHandler = async ({ request, locals, getClientAddress }) => {
	let body: {
		inventoryItemId?: string | null;
		bundleItems?: Array<{
			inventoryItemId: string;
			sku?: string;
			title?: string;
			askingPrice?: number;
		}>;
		senderName?: string;
		senderEmail?: string;
		message?: string;
		termsAccepted?: boolean;
		inquiryType?: 'PURCHASE' | 'QUESTION' | string;
		shippingZone?: string;
		agreedPrice?: number;
		postageAmount?: number;
		paymentMethod?: string;
		postalAddress?: string;
		websiteUrl?: string;
	};

	try {
		body = await request.json();
	} catch {
		return json({ error: 'Bad Request', message: 'Invalid JSON payload' }, { status: 400 });
	}

	// Honeypot check: bots filling hidden websiteUrl field are rejected silently/explicitly
	if (body.websiteUrl && body.websiteUrl.trim().length > 0) {
		return json({ error: 'Bad Request', message: 'Automated submission rejected.' }, { status: 400 });
	}

	let clientIp = 'unknown';
	try {
		if (typeof getClientAddress === 'function') {
			clientIp = getClientAddress();
		}
	} catch {
		clientIp = 'unknown';
	}

	const rawSenderEmail = (locals?.customer?.email || body.senderEmail || '').trim().toLowerCase();
	const rateLimitKey =
		clientIp !== 'unknown'
			? clientIp
			: locals?.customer?.id
				? `cust:${locals.customer.id}`
				: rawSenderEmail
					? `email:${rawSenderEmail}`
					: 'unknown_client';

	if (!checkRateLimit(rateLimitKey)) {
		return json(
			{
				error: 'Too Many Requests',
				message: 'Too many requests submitted recently. Please wait a few minutes before trying again.'
			},
			{ status: 429 }
		);
	}

	if (rawSenderEmail && rateLimitKey !== `email:${rawSenderEmail}` && !checkRateLimit(`email:${rawSenderEmail}`)) {
		return json(
			{
				error: 'Too Many Requests',
				message: 'Too many requests submitted recently from this email address. Please wait a few minutes before trying again.'
			},
			{ status: 429 }
		);
	}

	const isTestEnv = process.env.NODE_ENV === 'test' || process.env.VITEST === 'true';
	if (!isTestEnv) {
		if (!locals?.customer) {
			return json(
				{
					error: 'Unauthorized',
					message: 'Please sign in to your verified customer account before sending an inquiry.'
				},
				{ status: 401 }
			);
		}
		if (locals.customer.status === 'BLOCKED') {
			return json(
				{
					error: 'Forbidden',
					message: 'Your account is not permitted to send inquiries.'
				},
				{ status: 403 }
			);
		}
		if (!locals.customer.emailVerified) {
			return json(
				{
					error: 'Forbidden',
					message: 'Please verify your email address before sending an inquiry.'
				},
				{ status: 403 }
			);
		}
	}

	const senderName = (locals?.customer?.name || body.senderName || '').trim();
	const senderEmail = (locals?.customer?.email || body.senderEmail || '').trim();
	const rawMessage = (body.message || '').trim();
	const inquiryType = (body.inquiryType || 'QUESTION').trim().toUpperCase();
	const isPurchase = inquiryType === 'PURCHASE';

	if (!senderName || !senderEmail) {
		return json(
			{
				error: 'Bad Request',
				message: 'Name and email address are required.'
			},
			{ status: 400 }
		);
	}

	if (!isValidCustomerEmail(senderEmail)) {
		return json(
			{
				error: 'Bad Request',
				message: 'Please enter a valid email address.'
			},
			{ status: 400 }
		);
	}

	if (!isPurchase && !rawMessage) {
		return json(
			{
				error: 'Bad Request',
				message: 'Name, email address, and inquiry message are required.'
			},
			{ status: 400 }
		);
	}

	const config = getStorefrontConfigPayload();
	if (config.termsPage.requireTermsAcknowledgementOnInquiry && !body.termsAccepted) {
		return json(
			{
				error: 'Bad Request',
				message: 'You must acknowledge and agree to the Terms & Conditions before sending an inquiry.'
			},
			{ status: 400 }
		);
	}

	if (isPurchase) {
		if (locals?.customer?.status === 'BLOCKED') {
			return json(
				{ error: 'Forbidden', message: 'Your account is not permitted to place purchase holds.' },
				{ status: 403 }
			);
		}
		const paymentMethodsConfig = config.paymentMethods ?? DEFAULT_PAYMENT_METHODS;
		if (paymentMethodsConfig.enableInvoice === false) {
			return json(
				{
					error: 'Bad Request',
					message: 'Offline reserve / invoice holds are not currently enabled.'
				},
				{ status: 400 }
			);
		}

		const rawBundle = Array.isArray(body.bundleItems) ? body.bundleItems.filter((b) => b && b.inventoryItemId) : [];
		const itemId = (body.inventoryItemId || rawBundle[0]?.inventoryItemId || '').trim();
		const postalAddress = (body.postalAddress || '').trim();
		const paymentMethod = (body.paymentMethod || '').trim();

		if (!itemId || !postalAddress || !paymentMethod) {
			return json(
				{
					error: 'Bad Request',
					message: 'Item ID, postal delivery address, and payment method are required to place an item on hold.'
				},
				{ status: 400 }
			);
		}

		const db = getDb();

		if (!isTestEnv && locals?.customer) {
			const activeHolds = db
				.select({ total: count() })
				.from(orders)
				.where(
					and(
						eq(orders.customerId, locals.customer.id),
						or(eq(orders.status, 'AWAITING_PAYMENT'), eq(orders.status, 'CHECKOUT_LOCK'))
					)
				)
				.get();
			const activeHoldsCount = activeHolds?.total ?? 0;
			if (activeHoldsCount >= 3) {
				return json(
					{
						error: 'Too Many Requests',
						message:
							'You have reached the maximum limit of 3 active reserve holds. Please complete payment or wait for prior holds to expire.'
					},
					{ status: 429 }
				);
			}
		}

		const targetItemIds = rawBundle.length > 0 ? rawBundle.map((b) => b.inventoryItemId.trim()) : [itemId];
		let calculatedTotal = 0;
		const resolvedItemsForTax: Array<{
			inventoryItemId: string;
			sku?: string | null;
			title: string;
			price: number;
		}> = [];
		let resolvedCurrency = 'GBP';

		for (const targetId of targetItemIds) {
			const existingListing = db
				.select()
				.from(listings)
				.where(or(eq(listings.inventoryItemId, targetId), eq(listings.id, targetId)))
				.get();

			if (!existingListing) {
				return json(
					{ error: 'Not Found', message: `Listing "${targetId}" is no longer available.` },
					{ status: 404 }
				);
			}

			if (existingListing.status !== 'ACTIVE') {
				return json(
					{
						error: 'Conflict',
						message:
							existingListing.status === 'SOLD'
								? 'One or more selected items have already been sold.'
								: existingListing.status === 'RESERVED'
									? 'One or more selected items are already on hold for another user.'
									: 'One or more selected items are no longer available.'
					},
					{ status: 409 }
				);
			}
			calculatedTotal += existingListing.askingPrice ?? 0;
			resolvedCurrency = existingListing.currency || resolvedCurrency;
			let title = existingListing.sku || existingListing.inventoryItemId;
			try {
				const parsed = JSON.parse(existingListing.itemJson);
				if (parsed?.title) title = parsed.title;
			} catch {}
			resolvedItemsForTax.push({
				inventoryItemId: existingListing.inventoryItemId,
				sku: existingListing.sku,
				title,
				price: existingListing.askingPrice ?? 0
			});
		}

		const shippingOptions = config.shippingRates.options;
		const shippingZone = (body.shippingZone || shippingOptions[0]?.id || 'uk_1st').trim();
		const matchedOption = shippingOptions.find(
			(opt) => opt.id === shippingZone || opt.label === shippingZone
		);
		const postageAmount = Number((matchedOption?.amount ?? 1.25).toFixed(2));
		const agreedPrice = Number(calculatedTotal.toFixed(2));

		const minBundleValue = config.shippingRates.minimumBundleValue ?? 0;
		if (minBundleValue > 0 && agreedPrice > 0 && agreedPrice + 0.001 < minBundleValue) {
			return json(
				{
					error: 'Bad Request',
					message: `Basket subtotal (£${agreedPrice.toFixed(2)}) is below the minimum order value of £${minBundleValue.toFixed(2)}.`
				},
				{ status: 400 }
			);
		}

		const { plugin: taxPlugin, config: taxPluginConfig } = pluginRegistry.getActiveTaxPlugin(db);
		const taxResult = await taxPlugin.calculateTax(
			{
				items: resolvedItemsForTax,
				subtotal: agreedPrice,
				shippingAmount: postageAmount,
				shippingAddress: {
					countryCode: 'GB',
					countryName: postalAddress,
					postcode: ''
				},
				currency: resolvedCurrency
			},
			taxPluginConfig
		);
		const taxAmount = Number(taxResult.taxAmount.toFixed(2));
		const taxLabel = taxResult.taxLabel || 'Exempt';
		const totalAmount = Number((agreedPrice + postageAmount + taxAmount).toFixed(2));

		const message =
			rawMessage ||
			`Purchase / Hold Request (${targetItemIds.length} ${targetItemIds.length === 1 ? 'item' : 'items'}) via ${paymentMethod}. Shipping: ${matchedOption?.label || shippingZone} (£${postageAmount.toFixed(2)}). Total Payable: £${totalAmount.toFixed(2)}.`;

		const holdDurationDays = 7;

		const event = ShowcaseAdapter.createInquiryEvent({
			inventoryItemId: itemId,
			senderName,
			senderEmail,
			message,
			termsAccepted: Boolean(body.termsAccepted),
			inquiryType: 'PURCHASE',
			shippingZone,
			agreedPrice,
			postageAmount,
			taxAmount,
			taxLabel,
			paymentMethod,
			postalAddress,
			holdDurationDays,
			bundleItems: rawBundle.length > 0 ? rawBundle : undefined
		});

		const orderId = `ord_${createUlid()}`;
		const orderNumber = generateOrderNumber(db);
		const customerId =
			locals?.customer?.id ||
			`guest_${createHash('sha256').update(senderEmail).digest('hex').slice(0, 16)}`;
		const lockExpiresAt = new Date(Date.now() + holdDurationDays * 24 * 60 * 60 * 1000).toISOString();

		db.transaction((tx) => {
			tx.insert(orders)
				.values({
					id: orderId,
					orderNumber,
					customerId,
					customerEmail: senderEmail,
					customerName: senderName,
					status: 'AWAITING_PAYMENT',
					paymentMethod: paymentMethod || 'INQUIRY_HOLD',
					subtotalAmount: agreedPrice,
					shippingOptionId: matchedOption?.id || shippingZone,
					shippingLabel: matchedOption?.label || shippingZone,
					shippingAmount: postageAmount,
					taxAmount,
					taxLabel,
					totalAmount,
					currency: resolvedCurrency,
					shippingAddressJson: JSON.stringify({ postalAddress }),
					customerNote: message,
					expiresAt: lockExpiresAt,
					createdAt: event.timestamp,
					updatedAt: event.timestamp
				})
				.run();

			for (const targetId of targetItemIds) {
				const existingListing = tx
					.select()
					.from(listings)
					.where(or(eq(listings.inventoryItemId, targetId), eq(listings.id, targetId)))
					.get();

				let itemTitle = existingListing?.sku || targetId;
				let primaryImageHash: string | null = null;
				if (existingListing?.itemJson) {
					try {
						const parsed = JSON.parse(existingListing.itemJson);
						if (parsed.title) itemTitle = parsed.title;
						if (Array.isArray(parsed.imageHashes) && parsed.imageHashes[0]?.hash) {
							primaryImageHash = parsed.imageHashes[0].hash;
						}
					} catch {}
				}

				tx.insert(orderItems)
					.values({
						id: `ori_${createUlid()}`,
						orderId,
						inventoryItemId: existingListing?.inventoryItemId || targetId,
						listingId: existingListing?.id || null,
						sku: existingListing?.sku || null,
						title: itemTitle,
						price: existingListing?.askingPrice ?? 0,
						currency: existingListing?.currency || 'GBP',
						primaryImageHash
					})
					.run();
			}
		});

		notifyBackofficeSync('INQUIRY_RECEIVED', event.eventId);

		return json(
			{
				success: true,
				orderId,
				orderNumber,
				eventId: event.eventId,
				timestamp: event.timestamp,
				reservedAt: event.timestamp,
				holdDurationDays,
				type: event.type,
				inquiryType: 'PURCHASE',
				listingStatus: 'RESERVED',
				reservedCount: targetItemIds.length
			},
			{ status: 201 }
		);
	}

	const event = ShowcaseAdapter.createInquiryEvent({
		inventoryItemId: body.inventoryItemId ?? null,
		senderName,
		senderEmail,
		message: rawMessage,
		termsAccepted: Boolean(body.termsAccepted),
		inquiryType: 'QUESTION'
	});

	notifyBackofficeSync('INQUIRY_RECEIVED', event.eventId);

	return json(
		{
			success: true,
			eventId: event.eventId,
			timestamp: event.timestamp,
			type: event.type,
			inquiryType: 'QUESTION'
		},
		{ status: 201 }
	);
};
