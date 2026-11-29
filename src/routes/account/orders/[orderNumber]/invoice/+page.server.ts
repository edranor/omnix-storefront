// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { and, eq } from 'drizzle-orm';
import { getDb, getStorefrontConfigPayload } from '$lib/server/db';
import { orders, orderItems } from '$lib/server/db/schema';
import { buildCommercialInvoiceData } from '$lib/server/invoicing';

export const load: PageServerLoad = async ({ params, locals }) => {
	if (!locals.customer) {
		throw redirect(302, `/login?redirect=/account/orders/${params.orderNumber}/invoice`);
	}

	const db = getDb();
	const orderNumber = params.orderNumber;
	const orderRow = db
		.select()
		.from(orders)
		.where(and(eq(orders.orderNumber, orderNumber), eq(orders.customerId, locals.customer.id)))
		.get();

	if (!orderRow) {
		throw error(404, 'Order or commercial invoice not found.');
	}

	const itemRows = db
		.select()
		.from(orderItems)
		.where(eq(orderItems.orderId, orderRow.id))
		.all();

	const config = getStorefrontConfigPayload(db);
	const invoice = buildCommercialInvoiceData(orderRow, itemRows, config);

	return {
		invoice
	};
};
