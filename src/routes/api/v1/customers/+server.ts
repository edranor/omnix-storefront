import { json, type RequestHandler } from '@sveltejs/kit';
import { and, desc, eq } from 'drizzle-orm';
import { verifyBearerToken } from '$lib/server/auth/apiAuth';
import { revokeAllCustomerSessions, toSafeCustomer } from '$lib/server/auth/customerAuth';
import { getDb, getStorefrontConfigPayload } from '$lib/server/db';
import {
	customerAddresses,
	customerSessions,
	customers,
	emailVerificationCodes,
	listings,
	orderItems,
	orders
} from '$lib/server/db/schema';
import { sendTransactionalEmail } from '$lib/server/email';

export const GET: RequestHandler = async ({ request, platform }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	const db = getDb();
	const customerRows = db.select().from(customers).all();
	customerRows.sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email, undefined, { sensitivity: 'base' }));
	const allAddresses = db.select().from(customerAddresses).all();
	const allOrders = db.select().from(orders).all();

	const customersPayload = customerRows.map((row) => {
		const addrs = allAddresses.filter((a) => a.customerId === row.id);
		const custOrders = allOrders.filter((o) => o.customerId === row.id);
		return {
			...toSafeCustomer(row),
			notes: row.notes ?? null,
			orderCount: custOrders.length,
			paidOrderCount: custOrders.filter((o) => o.status === 'PAID' || o.status === 'DISPATCHED').length,
			totalSpent: Number(
				custOrders
					.filter((o) => o.status === 'PAID' || o.status === 'DISPATCHED')
					.reduce((acc, o) => acc + (o.totalAmount || 0), 0)
					.toFixed(2)
			),
			addresses: addrs
		};
	});

	return json({
		customers: customersPayload
	});
};

export const PATCH: RequestHandler = async ({ request, platform }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	let body: {
		customerId?: string;
		invoiceApproved?: boolean;
		invoiceRequested?: boolean;
		status?: 'ACTIVE' | 'BLOCKED';
		notes?: string | null;
	};
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Bad Request', message: 'Invalid JSON body.' }, { status: 400 });
	}

	const customerId = (body.customerId || '').trim();
	if (!customerId) {
		return json({ error: 'Bad Request', message: 'customerId is required.' }, { status: 400 });
	}

	const db = getDb();
	const existing = db.select().from(customers).where(eq(customers.id, customerId)).get();
	if (!existing) {
		return json({ error: 'Not Found', message: 'Customer not found.' }, { status: 404 });
	}

	const nowIso = new Date().toISOString();
	const updateFields: Record<string, any> = {
		updatedAt: nowIso
	};

	const newlyApprovedInvoice =
		body.invoiceApproved === true && !existing.invoiceApproved;

	if (typeof body.invoiceApproved === 'boolean') {
		updateFields.invoiceApproved = body.invoiceApproved;
		if (body.invoiceApproved) {
			updateFields.invoiceRequested = false;
		}
	}

	if (typeof body.invoiceRequested === 'boolean') {
		updateFields.invoiceRequested = body.invoiceRequested;
	} else if (body.invoiceApproved === false && existing.invoiceRequested) {
		// When invoiceApproved is explicitly set to false on a pending request, treat as denial and clear request
		updateFields.invoiceRequested = false;
	}

	if (body.status === 'ACTIVE' || body.status === 'BLOCKED') {
		updateFields.status = body.status;
	}

	if (body.notes !== undefined) {
		updateFields.notes = body.notes;
	}

	db.update(customers)
		.set(updateFields)
		.where(eq(customers.id, customerId))
		.run();

	// If customer is BLOCKED, immediately revoke sessions and release any unpaid orders
	if (body.status === 'BLOCKED') {
		revokeAllCustomerSessions(customerId);
		const unpaidOrders = db
			.select()
			.from(orders)
			.where(eq(orders.customerId, customerId))
			.all()
			.filter((o) => o.status === 'CHECKOUT_LOCK' || o.status === 'AWAITING_PAYMENT');

		for (const ord of unpaidOrders) {
			const items = db
				.select()
				.from(orderItems)
				.where(eq(orderItems.orderId, ord.id))
				.all();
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
			db.update(orders)
				.set({ status: 'CANCELLED', updatedAt: nowIso })
				.where(eq(orders.id, ord.id))
				.run();
		}
	}

	if (newlyApprovedInvoice) {
		const config = getStorefrontConfigPayload(db);
		await sendTransactionalEmail({
			to: existing.email,
			subject: `${config.branding.storeName} — Pay by Invoice Approved`,
			text: `Hello ${existing.name},\n\nYour account has been approved for Pay by Invoice (Bank Transfer, Cheque, or Postal Order) at ${config.branding.storeName}.\n\nYou can now select "Pay by Invoice" at checkout.\n\nBest regards,\n${config.branding.storeName}`
		});
	}

	const updated = db.select().from(customers).where(eq(customers.id, customerId)).get()!;
	return json({
		success: true,
		customer: {
			...toSafeCustomer(updated),
			notes: updated.notes ?? null
		}
	});
};

export const DELETE: RequestHandler = async ({ request, platform, url }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	const purge = url.searchParams.get('purge') === 'true';
	if (!purge) {
		return json(
			{ error: 'Bad Request', message: 'Query parameter purge=true is required to flush customers.' },
			{ status: 400 }
		);
	}

	const db = getDb();
	const deletedAddresses = db.delete(customerAddresses).run();
	const deletedSessions = db.delete(customerSessions).run();
	const deletedCodes = db.delete(emailVerificationCodes).run();
	const deletedCustomers = db.delete(customers).run();

	return json({
		clearedCustomersCount: Number(deletedCustomers.changes ?? 0),
		clearedAddressesCount: Number(deletedAddresses.changes ?? 0),
		status: 'PURGED',
		timestamp: new Date().toISOString()
	});
};
