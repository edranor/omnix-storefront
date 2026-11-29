// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { json, type RequestHandler } from '@sveltejs/kit';
import {
	checkKeyRotationRateLimit,
	getApiKeySources,
	getConfiguredPulseApiKey,
	MAX_ROTATION_GRACE_SECONDS,
	rotatePulseApiKey,
	rotateStorefrontApiKey,
	verifyBearerToken
} from '$lib/server/auth/apiAuth';

const NO_STORE_HEADERS = {
	'Cache-Control': 'no-store, no-cache, must-revalidate'
};

function resolveClientIp(getClientAddress?: () => string): string | undefined {
	if (typeof getClientAddress !== 'function') return undefined;
	try {
		return getClientAddress();
	} catch {
		return undefined;
	}
}

export const GET: RequestHandler = async ({ request, platform, url, getClientAddress }) => {
	const platformEnv = platform?.env as Record<string, unknown> | undefined;
	const clientIp = resolveClientIp(getClientAddress);
	const auth = verifyBearerToken(request, platformEnv, clientIp, { allowGraceKey: false });
	if (!auth.valid) return auth.errorResponse!;

	let pulseApiKey = getConfiguredPulseApiKey(platformEnv);
	if (!pulseApiKey && url.searchParams.get('ensurePulseKey') === 'true') {
		pulseApiKey = rotatePulseApiKey();
		console.info(`[Security][Audit] API key provisioned: target=pulse client=${clientIp ?? 'unknown'}`);
	}

	const sources = getApiKeySources(platformEnv);
	return json(
		{
			pulseApiKey: pulseApiKey ?? null,
			pulseKeySource: sources.pulseKeySource,
			storefrontKeySource: sources.storefrontKeySource,
			storefrontKeyRotatedAt: sources.storefrontKeyRotatedAt,
			storefrontKeyGraceUntil: sources.storefrontKeyGraceUntil
		},
		{ headers: NO_STORE_HEADERS }
	);
};

export const POST: RequestHandler = async ({ request, platform, getClientAddress }) => {
	const platformEnv = platform?.env as Record<string, unknown> | undefined;
	const clientIp = resolveClientIp(getClientAddress);
	const auth = verifyBearerToken(request, platformEnv, clientIp, { allowGraceKey: false });
	if (!auth.valid) return auth.errorResponse!;

	let body: { target?: string; newKey?: string | null; graceSeconds?: number | null };
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Bad Request', message: 'Invalid JSON body' }, { status: 400 });
	}

	const requestedNewKey = body.newKey ?? undefined;
	if (requestedNewKey !== undefined && (typeof requestedNewKey !== 'string' || requestedNewKey.trim().length < 32)) {
		return json(
			{ error: 'Bad Request', message: 'newKey must be at least 32 characters' },
			{ status: 400 }
		);
	}

	const requestedGraceSeconds = body.graceSeconds ?? undefined;
	if (
		requestedGraceSeconds !== undefined &&
		(typeof requestedGraceSeconds !== 'number' ||
			!Number.isFinite(requestedGraceSeconds) ||
			requestedGraceSeconds < 0 ||
			requestedGraceSeconds > MAX_ROTATION_GRACE_SECONDS)
	) {
		return json(
			{
				error: 'Bad Request',
				message: `graceSeconds must be a number between 0 and ${MAX_ROTATION_GRACE_SECONDS}`
			},
			{ status: 400 }
		);
	}

	if (body.target === 'storefront') {
		const rateLimitResponse = checkKeyRotationRateLimit(request, clientIp);
		if (rateLimitResponse) return rateLimitResponse;

		const storefrontApiKey = rotateStorefrontApiKey(requestedNewKey, {
			graceSeconds: requestedGraceSeconds,
			platformEnv
		});
		const sources = getApiKeySources(platformEnv);
		const nowIso = new Date().toISOString();
		console.info(
			`[Security][Audit] API key rotated: target=storefront client=${clientIp ?? 'unknown'} graceSeconds=${requestedGraceSeconds ?? 0} rotatedAt=${sources.storefrontKeyRotatedAt ?? nowIso}`
		);
		return json(
			{
				rotated: 'storefront',
				storefrontApiKey,
				storefrontKeySource: 'database',
				rotatedAt: sources.storefrontKeyRotatedAt,
				graceUntil: sources.storefrontKeyGraceUntil,
				timestamp: nowIso
			},
			{ headers: NO_STORE_HEADERS }
		);
	}

	if (body.target === 'pulse') {
		if (requestedGraceSeconds !== undefined) {
			return json(
				{
					error: 'Bad Request',
					message: 'graceSeconds is only supported for target "storefront"'
				},
				{ status: 400 }
			);
		}
		const rateLimitResponse = checkKeyRotationRateLimit(request, clientIp);
		if (rateLimitResponse) return rateLimitResponse;

		const pulseApiKey = rotatePulseApiKey(requestedNewKey);
		const nowIso = new Date().toISOString();
		console.info(
			`[Security][Audit] API key rotated: target=pulse client=${clientIp ?? 'unknown'} rotatedAt=${nowIso}`
		);
		return json(
			{
				rotated: 'pulse',
				pulseApiKey,
				pulseKeySource: 'database',
				timestamp: nowIso
			},
			{ headers: NO_STORE_HEADERS }
		);
	}

	return json(
		{ error: 'Bad Request', message: 'Invalid rotation target; expected "storefront" or "pulse"' },
		{ status: 400 }
	);
};
