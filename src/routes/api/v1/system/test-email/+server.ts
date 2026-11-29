// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { json, type RequestHandler } from '@sveltejs/kit';
import { verifyBearerToken } from '$lib/server/auth/apiAuth';
import { sendTestEmail } from '$lib/server/email';

export const POST: RequestHandler = async ({ request, platform }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	let recipient = '';
	try {
		const body = await request.json();
		recipient = body?.recipient?.trim() || '';
	} catch {
		// Empty or invalid JSON
	}

	if (!recipient) {
		return json({ error: 'Bad Request', message: 'Recipient email address is required' }, { status: 400 });
	}

	try {
		const result = await sendTestEmail(recipient);
		return json(result);
	} catch (err: unknown) {
		const message = err instanceof Error ? err.message : String(err);
		return json(
			{
				success: false,
				error: 'SMTP Error',
				message
			},
			{ status: 400 }
		);
	}
};
