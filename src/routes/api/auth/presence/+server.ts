// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { json, type RequestHandler } from '@sveltejs/kit';
import {
	clearCheckoutPresence,
	clearCollectorPresence,
	isCollectorActive,
	recordCollectorPresence
} from '$lib/server/metrics';
import { notifyBackofficeSync } from '$lib/server/syncStream';

export const POST: RequestHandler = async ({ request, locals }) => {
	const customer = locals.customer;
	if (!customer) {
		return json({ ok: true });
	}

	let body: { active?: boolean; tabId?: string } = {};
	try {
		body = await request.json();
	} catch {}

	const tabId =
		typeof body.tabId === 'string' && body.tabId.trim()
			? body.tabId.trim().slice(0, 64)
			: 'default';

	if (body.active === false) {
		const becameInactive = clearCollectorPresence(customer.id, tabId);
		if (becameInactive) {
			setTimeout(() => {
				if (!isCollectorActive(customer.id)) {
					clearCheckoutPresence(customer.id);
					notifyBackofficeSync('CUSTOMER_UPDATED');
				}
			}, 600);
		}
	} else {
		const becameActive = recordCollectorPresence(customer.id, tabId);
		if (becameActive) {
			notifyBackofficeSync('CUSTOMER_UPDATED');
		}
	}

	return json({ ok: true });
};

export const DELETE: RequestHandler = async ({ locals }) => {
	const customer = locals.customer;
	if (customer) {
		const removed = clearCollectorPresence(customer.id);
		clearCheckoutPresence(customer.id);
		if (removed) {
			notifyBackofficeSync('CUSTOMER_UPDATED');
		}
	}
	return json({ ok: true });
};
