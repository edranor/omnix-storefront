// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { json, type RequestHandler } from '@sveltejs/kit';
import { and, desc, eq } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { customerAddresses } from '$lib/server/db/schema';
import { notifyBackofficeSync } from '$lib/server/syncStream';
import { createUlid } from '$lib/server/utils/ulid';

export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.customer) {
		return json({ error: 'Unauthorized', message: 'Please sign in first.' }, { status: 401 });
	}
	if (!locals.customer.emailVerified) {
		return json({ error: 'Forbidden', message: 'Please verify your email address to manage addresses.' }, { status: 403 });
	}

	let body: {
		id?: string;
		label?: string;
		recipientName?: string;
		line1?: string;
		line2?: string;
		city?: string;
		county?: string;
		postcode?: string;
		countryCode?: string;
		countryName?: string;
		isDefault?: boolean;
	};
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Bad Request', message: 'Invalid JSON body.' }, { status: 400 });
	}

	const recipientName = (body.recipientName || locals.customer.name || '').trim();
	const line1 = (body.line1 || '').trim();
	const line2 = (body.line2 || '').trim() || null;
	const city = (body.city || '').trim();
	const county = (body.county || '').trim() || null;
	const postcode = (body.postcode || '').trim();
	const countryCode = (body.countryCode || 'GB').trim().toUpperCase();
	const countryName = (body.countryName || 'United Kingdom').trim();
	const label = (body.label || 'Delivery Address').trim();

	if (!recipientName || !line1 || !city || !postcode || !countryName) {
		return json(
			{
				error: 'Bad Request',
				message: 'Recipient name, address line 1, town/city, postcode, and country are required.'
			},
			{ status: 400 }
		);
	}

	const db = getDb();
	const now = new Date().toISOString();

	const existingList = db
		.select()
		.from(customerAddresses)
		.where(eq(customerAddresses.customerId, locals.customer.id))
		.all();

	const makeDefault = Boolean(body.isDefault) || existingList.length === 0;
	if (makeDefault) {
		db.update(customerAddresses)
			.set({ isDefault: false, updatedAt: now })
			.where(eq(customerAddresses.customerId, locals.customer.id))
			.run();
	}

	let addressId = body.id?.trim();
	if (addressId) {
		db.update(customerAddresses)
			.set({
				label,
				recipientName,
				line1,
				line2,
				city,
				county,
				postcode,
				countryCode,
				countryName,
				isDefault: makeDefault,
				updatedAt: now
			})
			.where(
				and(
					eq(customerAddresses.id, addressId),
					eq(customerAddresses.customerId, locals.customer.id)
				)
			)
			.run();
	} else {
		addressId = `adr_${createUlid()}`;
		db.insert(customerAddresses)
			.values({
				id: addressId,
				customerId: locals.customer.id,
				label,
				recipientName,
				line1,
				line2,
				city,
				county,
				postcode,
				countryCode,
				countryName,
				isDefault: makeDefault,
				createdAt: now,
				updatedAt: now
			})
			.run();
	}

	notifyBackofficeSync('CUSTOMER_UPDATED', locals.customer.id);

	const addresses = db
		.select()
		.from(customerAddresses)
		.where(eq(customerAddresses.customerId, locals.customer.id))
		.orderBy(desc(customerAddresses.isDefault), desc(customerAddresses.updatedAt))
		.all();

	return json({
		success: true,
		addressId,
		addresses
	});
};

export const DELETE: RequestHandler = async ({ url, locals }) => {
	if (!locals.customer) {
		return json({ error: 'Unauthorized', message: 'Please sign in first.' }, { status: 401 });
	}
	if (!locals.customer.emailVerified) {
		return json({ error: 'Forbidden', message: 'Please verify your email address to manage addresses.' }, { status: 403 });
	}
	const id = url.searchParams.get('id')?.trim();
	if (!id) {
		return json({ error: 'Bad Request', message: 'Address ID is required.' }, { status: 400 });
	}

	const db = getDb();
	db.delete(customerAddresses)
		.where(
			and(
				eq(customerAddresses.id, id),
				eq(customerAddresses.customerId, locals.customer.id)
			)
		)
		.run();

	notifyBackofficeSync('CUSTOMER_UPDATED', locals.customer.id);

	const addresses = db
		.select()
		.from(customerAddresses)
		.where(eq(customerAddresses.customerId, locals.customer.id))
		.orderBy(desc(customerAddresses.isDefault), desc(customerAddresses.updatedAt))
		.all();

	return json({ success: true, addresses });
};
