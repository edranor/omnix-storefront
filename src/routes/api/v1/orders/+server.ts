// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { json, type RequestHandler } from '@sveltejs/kit';
import { and, desc, eq } from 'drizzle-orm';
import { verifyBearerToken } from '$lib/server/auth/apiAuth';
import {
	expireStaleCheckoutLocks,
	releaseListingIfNoOtherActiveOrder
} from '$lib/server/auth/customerAuth';
import { getDb, getStorefrontConfigPayload } from '$lib/server/db';
import { listings, orderItems, orders } from '$lib/server/db/schema';
import { interpolateEmailTemplate, sendTransactionalEmail } from '$lib/server/email';
import { sendCommercialInvoiceEmail } from '$lib/server/invoicing';
import { invalidateSlowMetricsCache } from '$lib/server/metrics';
import { createUlid } from '$lib/server/utils/ulid';

export const GET: RequestHandler = async ({ request, platform }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	expireStaleCheckoutLocks();

	const db = getDb();
	const orderRows = db.select().from(orders).orderBy(desc(orders.createdAt)).all();
	const allOrderItems = db.select().from(orderItems).all();
	const itemsByOrderId = new Map<string, typeof allOrderItems>();
	for (const item of allOrderItems) {
		const list = itemsByOrderId.get(item.orderId);
		if (list) list.push(item);
		else itemsByOrderId.set(item.orderId, [item]);
	}

	const ordersPayload = orderRows.map((ord) => {
		const items = itemsByOrderId.get(ord.id) ?? [];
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

	return json({
		orders: ordersPayload
	});
};

export const PATCH: RequestHandler = async ({ request, platform }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	let body: {
		orderId?: string;
		orderNumber?: string;
		status?: 'AWAITING_PAYMENT' | 'PAID' | 'DISPATCHED' | 'CANCELLED';
		invoiceSent?: boolean;
		trackingNumber?: string | null;
		trackingCarrier?: string | null;
		paymentReference?: string | null;
	};
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Bad Request', message: 'Invalid JSON body.' }, { status: 400 });
	}

	const db = getDb();
	const existing = body.orderId
		? db.select().from(orders).where(eq(orders.id, body.orderId.trim())).get()
		: body.orderNumber
			? db.select().from(orders).where(eq(orders.orderNumber, body.orderNumber.trim())).get()
			: null;

	if (!existing) {
		return json({ error: 'Not Found', message: 'Order not found.' }, { status: 404 });
	}

	const nowIso = new Date().toISOString();
	const updateFields: Record<string, any> = {
		updatedAt: nowIso
	};

	if (body.invoiceSent && !existing.invoiceSentAt) {
		updateFields.invoiceSentAt = nowIso;
	}
	if (body.trackingNumber !== undefined) {
		updateFields.trackingNumber = body.trackingNumber ? body.trackingNumber.trim() : null;
	}
	if (body.trackingCarrier !== undefined) {
		updateFields.trackingCarrier = body.trackingCarrier ? body.trackingCarrier.trim() : null;
	}
	if (body.paymentReference !== undefined) {
		updateFields.paymentReference = body.paymentReference;
	}

	const items = db
		.select()
		.from(orderItems)
		.where(eq(orderItems.orderId, existing.id))
		.all();

	try {
		db.transaction((tx) => {
			if (body.status) {
				updateFields.status = body.status;
				if (body.status === 'PAID' && !existing.paidAt) {
					updateFields.paidAt = nowIso;
					updateFields.expiresAt = null;
					for (const item of items) {
						tx.update(listings)
							.set({ status: 'SOLD', updatedAt: nowIso })
							.where(eq(listings.inventoryItemId, item.inventoryItemId))
							.run();
					}
				} else if (body.status === 'DISPATCHED') {
					if (!existing.paidAt) updateFields.paidAt = nowIso;
					if (!existing.dispatchedAt) updateFields.dispatchedAt = nowIso;
					updateFields.expiresAt = null;
					for (const item of items) {
						tx.update(listings)
							.set({ status: 'SOLD', updatedAt: nowIso })
							.where(eq(listings.inventoryItemId, item.inventoryItemId))
							.run();
					}
				} else if (body.status === 'CANCELLED') {
					for (const item of items) {
						releaseListingIfNoOtherActiveOrder(tx, item.inventoryItemId, existing.id, nowIso);
					}
				}
			}

			tx.update(orders)
				.set(updateFields)
				.where(eq(orders.id, existing.id))
				.run();
		});
	} catch (err: any) {
		if (String(err?.message || '').includes('UNIQUE constraint failed')) {
			return json(
				{ error: 'Conflict', message: 'Duplicate payment reference.' },
				{ status: 409 }
			);
		}
		throw err;
	}

	const config = getStorefrontConfigPayload(db);
	if (body.status === 'DISPATCHED' && existing.status !== 'DISPATCHED') {
		const resolvedCarrier =
			body.trackingCarrier !== undefined
				? body.trackingCarrier?.trim() || null
				: existing.trackingCarrier ?? null;
		const resolvedTrackingNum =
			body.trackingNumber !== undefined
				? body.trackingNumber?.trim() || null
				: existing.trackingNumber ?? null;
		const trackingLine = resolvedTrackingNum
			? `\nTracking Reference: ${resolvedCarrier ? `${resolvedCarrier} — ` : ''}${resolvedTrackingNum}\n`
			: resolvedCarrier
				? `\nShipping Carrier: ${resolvedCarrier}\n`
				: '\n';
		const placeholders = {
			storeName: config.branding.storeName,
			orderNumber: existing.orderNumber,
			customerName: existing.customerName,
			shippingMethod: existing.shippingLabel,
			trackingInfo: trackingLine,
			taxAmount: (existing.taxAmount ?? 0).toFixed(2),
			taxLabel: existing.taxLabel ?? 'Exempt',
			totalAmount: existing.totalAmount.toFixed(2),
			paymentMethod: existing.paymentMethod
		};
		const subTpl = config.emailTemplates?.dispatchedSubject || `${config.branding.storeName} — Order ${existing.orderNumber} Dispatched`;
		const bodyTpl = config.emailTemplates?.dispatchedBody || `Hello {customerName},\n\nGreat news! Your order {orderNumber} has been dispatched via {shippingMethod}.{trackingInfo}\n\nThank you for collecting with {storeName}!`;
		await sendTransactionalEmail({
			to: existing.customerEmail,
			subject: interpolateEmailTemplate(subTpl, placeholders),
			text: interpolateEmailTemplate(bodyTpl, placeholders)
		});
	} else if (body.invoiceSent) {
		try {
			await sendCommercialInvoiceEmail(existing.id, db);
		} catch (err) {
			console.error('[Invoice Email Error]', err);
		}
	}

	const updated = db.select().from(orders).where(eq(orders.id, existing.id)).get()!;
	return json({
		success: true,
		order: {
			...updated,
			items
		}
	});
};

export const DELETE: RequestHandler = async ({ request, platform, url }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	const purge = url.searchParams.get('purge') === 'true';
	if (!purge) {
		return json(
			{ error: 'Bad Request', message: 'Query parameter purge=true is required to flush orders.' },
			{ status: 400 }
		);
	}

	const db = getDb();
	const { deletedItems, deletedOrders } = db.transaction((tx) => ({
		deletedItems: tx.delete(orderItems).run(),
		deletedOrders: tx.delete(orders).run()
	}));
	invalidateSlowMetricsCache();

	return json({
		clearedOrdersCount: Number(deletedOrders.changes ?? 0),
		clearedItemsCount: Number(deletedItems.changes ?? 0),
		status: 'PURGED',
		timestamp: new Date().toISOString()
	});
};

export const POST: RequestHandler = async ({ request, platform }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	let body: {
		orders?: Array<{
			id?: string;
			orderNumber?: string;
			customerId?: string;
			customerEmail?: string;
			customerName?: string;
			status?: string;
			paymentMethod?: string;
			paymentReference?: string | null;
			subtotalAmount?: number;
			shippingOptionId?: string;
			shippingLabel?: string;
			shippingAmount?: number;
			taxAmount?: number;
			taxLabel?: string | null;
			totalAmount?: number;
			currency?: string;
			shippingAddressJson?: string;
			shippingAddress?: unknown;
			customerNote?: string | null;
			invoiceSentAt?: string | null;
			paidAt?: string | null;
			dispatchedAt?: string | null;
			trackingNumber?: string | null;
			expiresAt?: string | null;
			createdAt?: string;
			updatedAt?: string;
			items?: Array<{
				id?: string;
				orderId?: string;
				inventoryItemId?: string;
				listingId?: string | null;
				sku?: string | null;
				title?: string;
				price?: number;
				currency?: string;
				primaryImageHash?: string | null;
			}>;
		}>;
	};
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Bad Request', message: 'Invalid JSON body.' }, { status: 400 });
	}

	if (!Array.isArray(body.orders)) {
		return json(
			{ error: 'Bad Request', message: 'Request body must include an orders array.' },
			{ status: 400 }
		);
	}

	const db = getDb();
	const now = new Date().toISOString();
	let upsertedCount = 0;
	let itemCount = 0;

	db.transaction((tx) => {
		for (const raw of body.orders!) {
			const orderNumber = typeof raw.orderNumber === 'string' ? raw.orderNumber.trim() : '';
			const candidateId = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : '';
			if (!orderNumber && !candidateId) continue;

			const byId = candidateId ? tx.select().from(orders).where(eq(orders.id, candidateId)).get() : undefined;
			const byNumber =
				byId ?? (orderNumber ? tx.select().from(orders).where(eq(orders.orderNumber, orderNumber)).get() : undefined);
			const targetId = byNumber?.id ?? (candidateId || createUlid());
			const resolvedOrderNumber = orderNumber || byNumber?.orderNumber || targetId;

			const shippingAddressJson =
				typeof raw.shippingAddressJson === 'string' && raw.shippingAddressJson.trim()
					? raw.shippingAddressJson
					: raw.shippingAddress !== undefined && raw.shippingAddress !== null
						? JSON.stringify(raw.shippingAddress)
						: byNumber?.shippingAddressJson ?? '{}';

			const values = {
				id: targetId,
				orderNumber: resolvedOrderNumber,
				customerId:
					typeof raw.customerId === 'string' && raw.customerId.trim()
						? raw.customerId.trim()
						: byNumber?.customerId ?? '',
				customerEmail:
					typeof raw.customerEmail === 'string' ? raw.customerEmail.trim().toLowerCase() : byNumber?.customerEmail ?? '',
				customerName: typeof raw.customerName === 'string' ? raw.customerName : byNumber?.customerName ?? '',
				status:
					typeof raw.status === 'string' && raw.status.trim()
						? raw.status.trim()
						: byNumber?.status ?? 'AWAITING_PAYMENT',
				paymentMethod:
					typeof raw.paymentMethod === 'string' && raw.paymentMethod.trim()
						? raw.paymentMethod.trim()
						: byNumber?.paymentMethod ?? 'INVOICE',
				paymentReference:
					raw.paymentReference !== undefined
						? (raw.paymentReference ?? null)
						: (byNumber?.paymentReference ?? null),
				subtotalAmount: typeof raw.subtotalAmount === 'number' ? raw.subtotalAmount : (byNumber?.subtotalAmount ?? 0),
				shippingOptionId:
					typeof raw.shippingOptionId === 'string' ? raw.shippingOptionId : (byNumber?.shippingOptionId ?? 'standard'),
				shippingLabel:
					typeof raw.shippingLabel === 'string' ? raw.shippingLabel : (byNumber?.shippingLabel ?? 'Standard'),
				shippingAmount: typeof raw.shippingAmount === 'number' ? raw.shippingAmount : (byNumber?.shippingAmount ?? 0),
				taxAmount: typeof raw.taxAmount === 'number' ? raw.taxAmount : (byNumber?.taxAmount ?? 0),
				taxLabel: raw.taxLabel !== undefined ? (raw.taxLabel ?? null) : (byNumber?.taxLabel ?? null),
				totalAmount: typeof raw.totalAmount === 'number' ? raw.totalAmount : (byNumber?.totalAmount ?? 0),
				currency:
					typeof raw.currency === 'string' && raw.currency.trim() ? raw.currency.trim() : (byNumber?.currency ?? 'GBP'),
				shippingAddressJson,
				customerNote: raw.customerNote !== undefined ? (raw.customerNote ?? null) : (byNumber?.customerNote ?? null),
				invoiceSentAt: raw.invoiceSentAt !== undefined ? (raw.invoiceSentAt ?? null) : (byNumber?.invoiceSentAt ?? null),
				paidAt: raw.paidAt !== undefined ? (raw.paidAt ?? null) : (byNumber?.paidAt ?? null),
				dispatchedAt: raw.dispatchedAt !== undefined ? (raw.dispatchedAt ?? null) : (byNumber?.dispatchedAt ?? null),
				trackingNumber: raw.trackingNumber !== undefined ? (raw.trackingNumber ?? null) : (byNumber?.trackingNumber ?? null),
				expiresAt: raw.expiresAt !== undefined ? (raw.expiresAt ?? null) : (byNumber?.expiresAt ?? null),
				createdAt:
					typeof raw.createdAt === 'string' && raw.createdAt.trim() ? raw.createdAt.trim() : (byNumber?.createdAt ?? now),
				updatedAt:
					typeof raw.updatedAt === 'string' && raw.updatedAt.trim() ? raw.updatedAt.trim() : (byNumber?.updatedAt ?? now)
			};

			if (byNumber) {
				tx.update(orders).set(values).where(eq(orders.id, targetId)).run();
			} else {
				tx.insert(orders).values(values).run();
			}
			upsertedCount++;

			if (Array.isArray(raw.items)) {
				tx.delete(orderItems).where(eq(orderItems.orderId, targetId)).run();
				for (const item of raw.items) {
					const itemId = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : createUlid();
					const itemValues = {
						id: itemId,
						orderId: targetId,
						inventoryItemId: typeof item.inventoryItemId === 'string' ? item.inventoryItemId : '',
						listingId: item.listingId ?? null,
						sku: item.sku ?? null,
						title: typeof item.title === 'string' ? item.title : 'Item',
						price: typeof item.price === 'number' ? item.price : 0,
						currency:
							typeof item.currency === 'string' && item.currency.trim() ? item.currency.trim() : values.currency,
						primaryImageHash: item.primaryImageHash ?? null
					};
					tx.insert(orderItems)
						.values(itemValues)
						.onConflictDoUpdate({
							target: orderItems.id,
							set: itemValues
						})
						.run();
					itemCount++;
				}
			}
		}
	});

	invalidateSlowMetricsCache();

	return json({
		upsertedCount,
		itemCount,
		status: 'OK'
	});
};
