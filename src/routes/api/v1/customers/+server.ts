// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { json, type RequestHandler } from '@sveltejs/kit';
import { and, desc, eq } from 'drizzle-orm';
import { verifyBearerToken } from '$lib/server/auth/apiAuth';
import {
	hashPasswordAsync,
	MAX_PASSWORD_LENGTH,
	releaseListingIfNoOtherActiveOrder,
	revokeAllCustomerSessions,
	toSafeCustomer
} from '$lib/server/auth/customerAuth';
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
import { createUlid } from '$lib/server/utils/ulid';

export const GET: RequestHandler = async ({ request, platform }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	const db = getDb();
	const customerRows = db.select().from(customers).all();
	customerRows.sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email, undefined, { sensitivity: 'base' }));
	const allAddresses = db.select().from(customerAddresses).all();
	const allOrders = db.select().from(orders).all();

	const addressesByCustomerId = new Map<string, typeof allAddresses>();
	for (const addr of allAddresses) {
		const list = addressesByCustomerId.get(addr.customerId);
		if (list) list.push(addr);
		else addressesByCustomerId.set(addr.customerId, [addr]);
	}

	const ordersByCustomerId = new Map<string, typeof allOrders>();
	for (const ord of allOrders) {
		const list = ordersByCustomerId.get(ord.customerId);
		if (list) list.push(ord);
		else ordersByCustomerId.set(ord.customerId, [ord]);
	}

	const customersPayload = customerRows.map((row) => {
		const addrs = addressesByCustomerId.get(row.id) ?? [];
		const custOrders = ordersByCustomerId.get(row.id) ?? [];
		const paidOrders = custOrders.filter((o) => o.status === 'PAID' || o.status === 'DISPATCHED');
		return {
			...toSafeCustomer(row),
			hasPassword: Boolean(row.passwordHash && row.passwordHash.startsWith('scrypt:')),
			abandonedLockCount: row.abandonedLocksCount ?? 0,
			notes: row.notes ?? null,
			orderCount: custOrders.length,
			paidOrderCount: paidOrders.length,
			totalSpent: Number(
				paidOrders
					.reduce((acc, o) => acc + (o.totalAmount || 0), 0)
					.toFixed(2)
			),
			addresses: addrs
		};
	});

	return json(
		{
			customers: customersPayload
		},
		{ headers: { 'Cache-Control': 'no-store' } }
	);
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
		newPassword?: string;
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

	if (body.newPassword !== undefined) {
		if (
			typeof body.newPassword !== 'string' ||
			body.newPassword.trim().length < 8 ||
			body.newPassword.length > MAX_PASSWORD_LENGTH
		) {
			return json(
				{
					error: 'Bad Request',
					message: `newPassword must be between 8 and ${MAX_PASSWORD_LENGTH} characters.`
				},
				{ status: 400 }
			);
		}
		updateFields.passwordHash = await hashPasswordAsync(body.newPassword);
	}

	db.transaction((tx) => {
		tx.update(customers)
			.set(updateFields)
			.where(eq(customers.id, customerId))
			.run();

		// If customer is BLOCKED, immediately release any unpaid orders and their reserved listings
		if (body.status === 'BLOCKED') {
			const unpaidOrders = tx
				.select()
				.from(orders)
				.where(eq(orders.customerId, customerId))
				.all()
				.filter((o) => o.status === 'CHECKOUT_LOCK' || o.status === 'AWAITING_PAYMENT');

			for (const ord of unpaidOrders) {
				const items = tx
					.select()
					.from(orderItems)
					.where(eq(orderItems.orderId, ord.id))
					.all();
				for (const item of items) {
					releaseListingIfNoOtherActiveOrder(tx, item.inventoryItemId, ord.id, nowIso);
				}
				tx.update(orders)
					.set({ status: 'CANCELLED', updatedAt: nowIso })
					.where(eq(orders.id, ord.id))
					.run();
			}
		}
	});

	if (body.newPassword !== undefined || body.status === 'BLOCKED') {
		revokeAllCustomerSessions(customerId);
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
	const { deletedAddresses, deletedCustomers } = db.transaction((tx) => {
		const addrs = tx.delete(customerAddresses).run();
		tx.delete(customerSessions).run();
		tx.delete(emailVerificationCodes).run();
		const custs = tx.delete(customers).run();
		return { deletedAddresses: addrs, deletedCustomers: custs };
	});

	return json({
		clearedCustomersCount: Number(deletedCustomers.changes ?? 0),
		clearedAddressesCount: Number(deletedAddresses.changes ?? 0),
		status: 'PURGED',
		timestamp: new Date().toISOString()
	});
};

export const POST: RequestHandler = async ({ request, platform }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	let body: {
		customers?: Array<{
			id?: string;
			email?: string;
			passwordHash?: string | null;
			name?: string;
			phone?: string | null;
			emailVerified?: boolean;
			status?: string;
			invoiceRequested?: boolean;
			invoiceRequestedAt?: string | null;
			invoiceApproved?: boolean;
			abandonedLockCount?: number;
			abandonedLocksCount?: number;
			notes?: string | null;
			createdAt?: string;
			updatedAt?: string;
			addresses?: Array<{
				id?: string;
				customerId?: string;
				label?: string;
				recipientName?: string;
				line1?: string;
				line2?: string | null;
				city?: string;
				county?: string | null;
				postcode?: string;
				countryCode?: string;
				countryName?: string;
				isDefault?: boolean;
				createdAt?: string;
				updatedAt?: string;
			}>;
		}>;
	};
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Bad Request', message: 'Invalid JSON body.' }, { status: 400 });
	}

	if (!Array.isArray(body.customers)) {
		return json(
			{ error: 'Bad Request', message: 'Request body must include a customers array.' },
			{ status: 400 }
		);
	}

	const db = getDb();
	const now = new Date().toISOString();
	let upsertedCount = 0;
	let addressCount = 0;

	db.transaction((tx) => {
		for (const raw of body.customers!) {
			const email = typeof raw.email === 'string' ? raw.email.trim().toLowerCase() : '';
			if (!email) continue;

			const candidateId = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : createUlid();
			const byId = tx.select().from(customers).where(eq(customers.id, candidateId)).get();
			const byEmail = byId ?? tx.select().from(customers).where(eq(customers.email, email)).get();
			const targetId = byEmail?.id ?? candidateId;

			const resolvedPasswordHash =
				typeof raw.passwordHash === 'string' && raw.passwordHash.trim().length > 0
					? raw.passwordHash.trim()
					: byEmail?.passwordHash ?? `!disabled:${createUlid()}`;

			const resolvedCreatedAt =
				typeof raw.createdAt === 'string' && raw.createdAt.trim()
					? raw.createdAt.trim()
					: byEmail?.createdAt ?? now;
			const resolvedUpdatedAt =
				typeof raw.updatedAt === 'string' && raw.updatedAt.trim()
					? raw.updatedAt.trim()
					: byEmail?.updatedAt ?? now;
			const resolvedAbandonedCount =
				typeof raw.abandonedLockCount === 'number'
					? raw.abandonedLockCount
					: typeof raw.abandonedLocksCount === 'number'
						? raw.abandonedLocksCount
						: byEmail?.abandonedLocksCount ?? 0;

			const values = {
				id: targetId,
				email,
				passwordHash: resolvedPasswordHash,
				name: typeof raw.name === 'string' ? raw.name : byEmail?.name ?? '',
				phone: raw.phone !== undefined ? (raw.phone ?? null) : (byEmail?.phone ?? null),
				emailVerified:
					typeof raw.emailVerified === 'boolean' ? raw.emailVerified : (byEmail?.emailVerified ?? false),
				status:
					typeof raw.status === 'string' && raw.status.trim()
						? raw.status.trim()
						: (byEmail?.status ?? 'ACTIVE'),
				invoiceRequested:
					typeof raw.invoiceRequested === 'boolean'
						? raw.invoiceRequested
						: (byEmail?.invoiceRequested ?? false),
				invoiceRequestedAt:
					raw.invoiceRequestedAt !== undefined
						? (raw.invoiceRequestedAt ?? null)
						: (byEmail?.invoiceRequestedAt ?? null),
				invoiceApproved:
					typeof raw.invoiceApproved === 'boolean'
						? raw.invoiceApproved
						: (byEmail?.invoiceApproved ?? false),
				abandonedLocksCount: resolvedAbandonedCount,
				notes: raw.notes !== undefined ? (raw.notes ?? null) : (byEmail?.notes ?? null),
				createdAt: resolvedCreatedAt,
				updatedAt: resolvedUpdatedAt
			};

			if (byEmail) {
				tx.update(customers).set(values).where(eq(customers.id, targetId)).run();
			} else {
				tx.insert(customers).values(values).run();
			}
			upsertedCount++;

			if (Array.isArray(raw.addresses)) {
				tx.delete(customerAddresses).where(eq(customerAddresses.customerId, targetId)).run();
				for (const addr of raw.addresses) {
					const addrId = typeof addr.id === 'string' && addr.id.trim() ? addr.id.trim() : createUlid();
					const addrCreatedAt =
						typeof addr.createdAt === 'string' && addr.createdAt.trim() ? addr.createdAt.trim() : now;
					const addrUpdatedAt =
						typeof addr.updatedAt === 'string' && addr.updatedAt.trim() ? addr.updatedAt.trim() : now;
					const addrValues = {
						id: addrId,
						customerId: targetId,
						label: typeof addr.label === 'string' && addr.label.trim() ? addr.label.trim() : 'Home',
						recipientName: typeof addr.recipientName === 'string' ? addr.recipientName : values.name,
						line1: typeof addr.line1 === 'string' ? addr.line1 : '',
						line2: addr.line2 ?? null,
						city: typeof addr.city === 'string' ? addr.city : '',
						county: addr.county ?? null,
						postcode: typeof addr.postcode === 'string' ? addr.postcode : '',
						countryCode:
							typeof addr.countryCode === 'string' && addr.countryCode.trim()
								? addr.countryCode.trim()
								: 'GB',
						countryName:
							typeof addr.countryName === 'string' && addr.countryName.trim()
								? addr.countryName.trim()
								: 'United Kingdom',
						isDefault: Boolean(addr.isDefault),
						createdAt: addrCreatedAt,
						updatedAt: addrUpdatedAt
					};
					tx.insert(customerAddresses)
						.values(addrValues)
						.onConflictDoUpdate({
							target: customerAddresses.id,
							set: addrValues
						})
						.run();
					addressCount++;
				}
			}
		}
	});

	return json({
		upsertedCount,
		addressCount,
		status: 'OK'
	});
};
