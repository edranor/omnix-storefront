import { json, type RequestHandler } from '@sveltejs/kit';
import { clearCheckoutPresence, recordCheckoutPresence } from '$lib/server/metrics';
import { notifyBackofficeSync } from '$lib/server/syncStream';

export const POST: RequestHandler = async ({ request, locals, getClientAddress }) => {
	let body: { itemCount?: number; active?: boolean } = {};
	try {
		body = await request.json();
	} catch {}

	let ip = 'unknown';
	try {
		ip = getClientAddress();
	} catch {}

	const visitorKey = locals.customer?.id || `anon_${ip}`;
	const itemCount = typeof body.itemCount === 'number' ? body.itemCount : 0;

	if (body.active === false || itemCount <= 0) {
		clearCheckoutPresence(visitorKey);
	} else {
		recordCheckoutPresence(visitorKey, itemCount);
	}

	notifyBackofficeSync('ORDER_UPDATED');

	return json({ ok: true });
};

export const DELETE: RequestHandler = async ({ locals, getClientAddress }) => {
	let ip = 'unknown';
	try {
		ip = getClientAddress();
	} catch {}

	const visitorKey = locals.customer?.id || `anon_${ip}`;
	clearCheckoutPresence(visitorKey);
	notifyBackofficeSync('ORDER_UPDATED');

	return json({ ok: true });
};
