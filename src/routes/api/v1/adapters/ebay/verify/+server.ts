import { json, type RequestHandler } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { verifyBearerToken } from '$lib/server/auth/apiAuth';
import { getDb } from '$lib/server/db';
import { adapterCredentials } from '$lib/server/db/schema';
import type { EbayAdapterConfigPayload } from '../config/+server';

export const POST: RequestHandler = async ({ request, platform }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	let config: EbayAdapterConfigPayload;
	try {
		config = await request.json();
	} catch {
		config = {};
	}

	// If payload didn't supply credentials, load from DB
	if (!config.clientId || !config.clientSecret) {
		const db = getDb();
		const row = db
			.select()
			.from(adapterCredentials)
			.where(eq(adapterCredentials.adapterId, 'ebay'))
			.get();
		if (row?.encryptedCredentialsJson) {
			try {
				const saved = JSON.parse(row.encryptedCredentialsJson) as EbayAdapterConfigPayload;
				config = { ...saved, ...config };
			} catch {
				// ignore parse failure
			}
		}
	}

	const env = (config.environment || 'SANDBOX').trim().toUpperCase();
	const marketplaceId = (config.marketplaceId || 'EBAY_GB').trim().toUpperCase();
	const clientId = (config.clientId || '').trim();
	const clientSecret = (config.clientSecret || '').trim();

	if (!clientId || !clientSecret) {
		return json({
			ok: false,
			environment: env,
			marketplaceId,
			message: 'Client ID and Client Secret are required to verify eBay connectivity.'
		});
	}

	const tokenUrl =
		env === 'PRODUCTION'
			? 'https://api.ebay.com/identity/v1/oauth2/token'
			: 'https://api.sandbox.ebay.com/identity/v1/oauth2/token';

	try {
		const authHeader = 'Basic ' + Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
		const res = await fetch(tokenUrl, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/x-www-form-urlencoded',
				Authorization: authHeader
			},
			body: 'grant_type=client_credentials&scope=https%3A%2F%2Fapi.ebay.com%2Foauth%2Fapi_scope'
		});

		if (res.ok) {
			const data = (await res.json()) as { access_token?: string; token_type?: string };
			const hasToken = Boolean(data.access_token);
			return json({
				ok: hasToken,
				environment: env,
				marketplaceId,
				sellerUsername: env === 'SANDBOX' ? 'eBay Sandbox Verified' : 'eBay Production Verified',
				message: hasToken
					? `Successfully authenticated with eBay (${env}). Client Keyset verified.`
					: 'eBay OAuth endpoint returned OK without access token.'
			});
		}

		const errBody = await res.text();
		return json({
			ok: false,
			environment: env,
			marketplaceId,
			message: `eBay OAuth verification returned HTTP ${res.status}: ${errBody}`
		});
	} catch (e: unknown) {
		const err = e instanceof Error ? e.message : String(e);
		return json({
			ok: false,
			environment: env,
			marketplaceId,
			message: `Network error connecting to eBay OAuth (${tokenUrl}): ${err}`
		});
	}
};
