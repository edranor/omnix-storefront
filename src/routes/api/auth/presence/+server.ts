import { json, type RequestHandler } from '@sveltejs/kit';
import {
	clearCheckoutPresence,
	clearCollectorPresence,
	recordCollectorPresence
} from '$lib/server/metrics';
import { notifyBackofficeSync } from '$lib/server/syncStream';

export const POST: RequestHandler = async ({ request, locals }) => {
	const customer = locals.customer;
	if (!customer) {
		return json({ ok: true });
	}

	let body: { active?: boolean } = {};
	try {
		body = await request.json();
	} catch {}

	if (body.active === false) {
		const removed = clearCollectorPresence(customer.id);
		clearCheckoutPresence(customer.id);
		if (removed) {
			notifyBackofficeSync('CUSTOMER_UPDATED');
		}
	} else {
		const becameActive = recordCollectorPresence(customer.id);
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
