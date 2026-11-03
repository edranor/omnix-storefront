import { json, type RequestHandler } from '@sveltejs/kit';
import { ShowcaseAdapter } from '$lib/server/adapters/ShowcaseAdapter';
import { getStorefrontConfigPayload } from '$lib/server/db';

export const POST: RequestHandler = async ({ request }) => {
	let body: {
		inventoryItemId?: string | null;
		senderName?: string;
		senderEmail?: string;
		message?: string;
		termsAccepted?: boolean;
	};

	try {
		body = await request.json();
	} catch {
		return json({ error: 'Bad Request', message: 'Invalid JSON payload' }, { status: 400 });
	}

	const senderName = (body.senderName || '').trim();
	const senderEmail = (body.senderEmail || '').trim();
	const message = (body.message || '').trim();

	if (!senderName || !senderEmail || !message) {
		return json(
			{
				error: 'Bad Request',
				message: 'Name, email address, and inquiry message are required.'
			},
			{ status: 400 }
		);
	}

	const config = getStorefrontConfigPayload();
	if (config.termsPage.requireTermsAcknowledgementOnInquiry && !body.termsAccepted) {
		return json(
			{
				error: 'Bad Request',
				message: 'You must acknowledge and agree to the Terms & Conditions before sending an inquiry.'
			},
			{ status: 400 }
		);
	}

	const event = ShowcaseAdapter.createInquiryEvent({
		inventoryItemId: body.inventoryItemId ?? null,
		senderName,
		senderEmail,
		message,
		termsAccepted: Boolean(body.termsAccepted)
	});

	return json(
		{
			success: true,
			eventId: event.eventId,
			timestamp: event.timestamp
		},
		{ status: 201 }
	);
};
