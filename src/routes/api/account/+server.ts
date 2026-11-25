import { json, type RequestHandler } from '@sveltejs/kit';
import { desc, eq } from 'drizzle-orm';
import { toSafeCustomer } from '$lib/server/auth/customerAuth';
import { getDb, getPublicStorefrontConfigPayload } from '$lib/server/db';
import {
	customerAddresses,
	customers,
	orderItems,
	orders
} from '$lib/server/db/schema';
import { notifyBackofficeSync } from '$lib/server/syncStream';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.customer) {
		return json({ error: 'Unauthorized', message: 'Please sign in to view your account.' }, { status: 401 });
	}

	const db = getDb();
	const customerRow = db
		.select()
		.from(customers)
		.where(eq(customers.id, locals.customer.id))
		.get();

	if (!customerRow || customerRow.status === 'BLOCKED') {
		return json({ error: 'Forbidden', message: 'Account unavailable.' }, { status: 403 });
	}

	if (!customerRow.emailVerified) {
		return json(
			{ error: 'Forbidden', message: 'Please verify your email address to access your account.' },
			{ status: 403 }
		);
	}

	const addresses = db
		.select()
		.from(customerAddresses)
		.where(eq(customerAddresses.customerId, customerRow.id))
		.orderBy(desc(customerAddresses.isDefault), desc(customerAddresses.updatedAt))
		.all();

	const customerOrders = db
		.select()
		.from(orders)
		.where(eq(orders.customerId, customerRow.id))
		.orderBy(desc(orders.createdAt))
		.all();

	const ordersWithItems = customerOrders.map((ord) => {
		const items = db
			.select()
			.from(orderItems)
			.where(eq(orderItems.orderId, ord.id))
			.all();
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

	const config = getPublicStorefrontConfigPayload(db);

	return json(
		{
			customer: toSafeCustomer(customerRow),
			addresses,
			orders: ordersWithItems,
			paymentMethods: config.paymentMethods
		},
		{ headers: { 'Cache-Control': 'no-store' } }
	);
};

export const PATCH: RequestHandler = async ({ request, locals }) => {
	if (!locals.customer) {
		return json({ error: 'Unauthorized', message: 'Please sign in first.' }, { status: 401 });
	}

	if (!locals.customer.emailVerified) {
		return json(
			{ error: 'Forbidden', message: 'Please verify your email address to access your account.' },
			{ status: 403 }
		);
	}

	let body: {
		action?: 'UPDATE_PROFILE' | 'REQUEST_INVOICE_APPROVAL';
		name?: string;
		phone?: string;
	};
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Bad Request', message: 'Invalid JSON body.' }, { status: 400 });
	}

	const db = getDb();
	const now = new Date().toISOString();

	if (body.action === 'REQUEST_INVOICE_APPROVAL') {
		if (!locals.customer.emailVerified) {
			return json(
				{
					error: 'Forbidden',
					message: 'Please verify your email address before requesting Invoice Payment approval.'
				},
				{ status: 403 }
			);
		}

		db.update(customers)
			.set({
				invoiceRequested: true,
				invoiceRequestedAt: now,
				updatedAt: now
			})
			.where(eq(customers.id, locals.customer.id))
			.run();

		notifyBackofficeSync('INVOICE_APPROVAL_REQUESTED', locals.customer.id);
	} else {
		const nextName = (body.name ?? locals.customer.name).trim();
		if (nextName.length < 2) {
			return json({ error: 'Bad Request', message: 'Name must be at least 2 characters.' }, { status: 400 });
		}
		const nextPhone = body.phone !== undefined ? body.phone.trim() || null : locals.customer.phone;

		db.update(customers)
			.set({
				name: nextName,
				phone: nextPhone,
				updatedAt: now
			})
			.where(eq(customers.id, locals.customer.id))
			.run();

		notifyBackofficeSync('CUSTOMER_UPDATED', locals.customer.id);
	}

	const updated = db
		.select()
		.from(customers)
		.where(eq(customers.id, locals.customer.id))
		.get()!;

	return json({
		success: true,
		customer: toSafeCustomer(updated)
	});
};
