import { json, type RequestHandler } from '@sveltejs/kit';
import { EbayAdapter } from '$lib/server/adapters/EbayAdapter';
import { verifyEbayWebhookSignature } from '$lib/server/auth/apiAuth';

export const POST: RequestHandler = async ({ request, platform }) => {
	const rawBody = await request.text();
	const signatureHeader =
		request.headers.get('x-ebay-signature') || request.headers.get('X-EBAY-SIGNATURE');

	const isValid = verifyEbayWebhookSignature(
		rawBody,
		signatureHeader,
		platform?.env as Record<string, unknown> | undefined
	);

	if (!isValid) {
		return json(
			{ error: 'Unauthorized', message: 'Invalid or missing X-EBAY-SIGNATURE header' },
			{ status: 401 }
		);
	}

	let parsed: Record<string, unknown>;
	try {
		parsed = JSON.parse(rawBody);
	} catch {
		return json({ error: 'Bad Request', message: 'Invalid JSON webhook body' }, { status: 400 });
	}

	const events = EbayAdapter.processWebhookPayload(parsed);

	return json({
		received: true,
		eventsEmitted: events.length,
		eventIds: events.map((e) => e.eventId)
	});
};
