// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { json, type RequestHandler } from '@sveltejs/kit';
import { clearCheckoutPresence, recordCheckoutPresence } from '$lib/server/metrics';
import { notifyBackofficeSync } from '$lib/server/syncStream';

export const POST: RequestHandler = async ({ request, locals }) => {
	const customer = locals.customer;
	if (!customer) {
		return json({ ok: true });
	}

	let body: { itemCount?: number; active?: boolean } = {};
	try {
		body = await request.json();
	} catch {}

	const itemCount = typeof body.itemCount === 'number' ? body.itemCount : 0;

	const changed =
		body.active === false || itemCount <= 0
			? clearCheckoutPresence(customer.id)
			: recordCheckoutPresence(customer.id, itemCount);

	if (changed) {
		notifyBackofficeSync('ORDER_UPDATED');
	}

	return json({ ok: true });
};

export const DELETE: RequestHandler = async ({ locals }) => {
	const customer = locals.customer;
	if (!customer) {
		return json({ ok: true });
	}

	if (clearCheckoutPresence(customer.id)) {
		notifyBackofficeSync('ORDER_UPDATED');
	}

	return json({ ok: true });
};
