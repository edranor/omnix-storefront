import { json, type RequestHandler } from '@sveltejs/kit';
import {
	getApiKeySources,
	getConfiguredPulseApiKey,
	rotatePulseApiKey,
	rotateStorefrontApiKey,
	verifyBearerToken
} from '$lib/server/auth/apiAuth';

const NO_STORE_HEADERS = {
	'Cache-Control': 'no-store, no-cache, must-revalidate'
};

export const GET: RequestHandler = async ({ request, platform, url }) => {
	const platformEnv = platform?.env as Record<string, unknown> | undefined;
	const auth = verifyBearerToken(request, platformEnv);
	if (!auth.valid) return auth.errorResponse!;

	let pulseApiKey = getConfiguredPulseApiKey(platformEnv);
	if (!pulseApiKey && url.searchParams.get('ensurePulseKey') === 'true') {
		pulseApiKey = rotatePulseApiKey();
	}

	const sources = getApiKeySources(platformEnv);
	return json(
		{
			pulseApiKey: pulseApiKey ?? null,
			pulseKeySource: sources.pulseKeySource,
			storefrontKeySource: sources.storefrontKeySource
		},
		{ headers: NO_STORE_HEADERS }
	);
};

export const POST: RequestHandler = async ({ request, platform }) => {
	const platformEnv = platform?.env as Record<string, unknown> | undefined;
	const auth = verifyBearerToken(request, platformEnv);
	if (!auth.valid) return auth.errorResponse!;

	let body: { target?: string; newKey?: string };
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Bad Request', message: 'Invalid JSON body' }, { status: 400 });
	}

	if (body.newKey !== undefined && (typeof body.newKey !== 'string' || body.newKey.trim().length < 32)) {
		return json(
			{ error: 'Bad Request', message: 'newKey must be at least 32 characters' },
			{ status: 400 }
		);
	}

	if (body.target === 'storefront') {
		const storefrontApiKey = rotateStorefrontApiKey(body.newKey);
		return json(
			{
				rotated: 'storefront',
				storefrontApiKey,
				storefrontKeySource: 'database',
				timestamp: new Date().toISOString()
			},
			{ headers: NO_STORE_HEADERS }
		);
	}

	if (body.target === 'pulse') {
		const pulseApiKey = rotatePulseApiKey(body.newKey);
		return json(
			{
				rotated: 'pulse',
				pulseApiKey,
				pulseKeySource: 'database',
				timestamp: new Date().toISOString()
			},
			{ headers: NO_STORE_HEADERS }
		);
	}

	return json(
		{ error: 'Bad Request', message: 'Invalid rotation target; expected "storefront" or "pulse"' },
		{ status: 400 }
	);
};
