import { json, type RequestHandler } from '@sveltejs/kit';
import { and, desc, eq } from 'drizzle-orm';
import { verifyBearerToken } from '$lib/server/auth/apiAuth';
import { expireStaleCheckoutLocks } from '$lib/server/auth/customerAuth';
import { getDb, getStorefrontConfigPayload } from '$lib/server/db';
import { listings, orderItems, orders } from '$lib/server/db/schema';
import { interpolateEmailTemplate, sendTransactionalEmail } from '$lib/server/email';
import { sendCommercialInvoiceEmail } from '$lib/server/invoicing';
import { invalidateSlowMetricsCache } from '$lib/server/metrics';

export const GET: RequestHandler = async ({ request, platform }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	expireStaleCheckoutLocks();

	const db = getDb();
	const orderRows = db.select().from(orders).orderBy(desc(orders.createdAt)).all();
	const allOrderItems = db.select().from(orderItems).all();

	const ordersPayload = orderRows.map((ord) => {
		const items = allOrderItems.filter((i) => i.orderId === ord.id);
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
		updateFields.trackingNumber = body.trackingNumber;
	}
	if (body.paymentReference !== undefined) {
		updateFields.paymentReference = body.paymentReference;
	}

	const items = db
		.select()
		.from(orderItems)
		.where(eq(orderItems.orderId, existing.id))
		.all();

	if (body.status) {
		updateFields.status = body.status;
		if (body.status === 'PAID' && !existing.paidAt) {
			updateFields.paidAt = nowIso;
			updateFields.expiresAt = null;
			for (const item of items) {
				db.update(listings)
					.set({ status: 'SOLD', updatedAt: nowIso })
					.where(eq(listings.inventoryItemId, item.inventoryItemId))
					.run();
			}
		} else if (body.status === 'DISPATCHED') {
			if (!existing.paidAt) updateFields.paidAt = nowIso;
			if (!existing.dispatchedAt) updateFields.dispatchedAt = nowIso;
			updateFields.expiresAt = null;
			for (const item of items) {
				db.update(listings)
					.set({ status: 'SOLD', updatedAt: nowIso })
					.where(eq(listings.inventoryItemId, item.inventoryItemId))
					.run();
			}
		} else if (body.status === 'CANCELLED') {
			for (const item of items) {
				db.update(listings)
					.set({ status: 'ACTIVE', updatedAt: nowIso })
					.where(
						and(
							eq(listings.inventoryItemId, item.inventoryItemId),
							eq(listings.status, 'RESERVED')
						)
					)
					.run();
			}
		}
	}

	db.update(orders)
		.set(updateFields)
		.where(eq(orders.id, existing.id))
		.run();

	const config = getStorefrontConfigPayload(db);
	if (body.status === 'DISPATCHED' && existing.status !== 'DISPATCHED') {
		const trackingLine = body.trackingNumber
			? `\nTracking Reference: ${body.trackingNumber}\n`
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
	const deletedItems = db.delete(orderItems).run();
	const deletedOrders = db.delete(orders).run();
	invalidateSlowMetricsCache();

	return json({
		clearedOrdersCount: Number(deletedOrders.changes ?? 0),
		clearedItemsCount: Number(deletedItems.changes ?? 0),
		status: 'PURGED',
		timestamp: new Date().toISOString()
	});
};
