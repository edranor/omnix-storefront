import { json, type RequestHandler } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { verifyBearerToken } from '$lib/server/auth/apiAuth';
import { getDb } from '$lib/server/db';
import { adapterCredentials } from '$lib/server/db/schema';

export interface EbayAdapterConfigPayload {
	enabled?: boolean;
	environment?: string;
	marketplaceId?: string;
	clientId?: string;
	devId?: string;
	clientSecret?: string;
	ruName?: string;
	refreshToken?: string;
	merchantLocationKey?: string;
	fulfillmentPolicyId?: string;
	paymentPolicyId?: string;
	returnPolicyId?: string;
}

const DEFAULT_CONFIG: EbayAdapterConfigPayload = {
	enabled: false,
	environment: 'SANDBOX',
	marketplaceId: 'EBAY_GB',
	clientId: '',
	devId: '',
	clientSecret: '',
	ruName: '',
	refreshToken: '',
	merchantLocationKey: 'DEFAULT_UK',
	fulfillmentPolicyId: '',
	paymentPolicyId: '',
	returnPolicyId: ''
};

export const GET: RequestHandler = async ({ request, platform }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	const db = getDb();
	const row = db
		.select()
		.from(adapterCredentials)
		.where(eq(adapterCredentials.adapterId, 'ebay'))
		.get();

	if (!row) {
		return json(DEFAULT_CONFIG);
	}

	try {
		const parsed = JSON.parse(row.encryptedCredentialsJson) as EbayAdapterConfigPayload;
		return json({
			...DEFAULT_CONFIG,
			...parsed,
			enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : row.isConfigured
		});
	} catch {
		return json(DEFAULT_CONFIG);
	}
};

export const PUT: RequestHandler = async ({ request, platform }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	let body: EbayAdapterConfigPayload;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Bad Request', message: 'Invalid JSON body.' }, { status: 400 });
	}

	const config: EbayAdapterConfigPayload = {
		enabled: Boolean(body.enabled),
		environment: (body.environment || 'SANDBOX').trim().toUpperCase(),
		marketplaceId: (body.marketplaceId || 'EBAY_GB').trim().toUpperCase(),
		clientId: (body.clientId || '').trim(),
		devId: (body.devId || '').trim(),
		clientSecret: (body.clientSecret || '').trim(),
		ruName: (body.ruName || '').trim(),
		refreshToken: (body.refreshToken || '').trim(),
		merchantLocationKey: (body.merchantLocationKey || 'DEFAULT_UK').trim(),
		fulfillmentPolicyId: (body.fulfillmentPolicyId || '').trim(),
		paymentPolicyId: (body.paymentPolicyId || '').trim(),
		returnPolicyId: (body.returnPolicyId || '').trim()
	};

	const db = getDb();
	const now = new Date().toISOString();
	const isConfigured = Boolean(config.enabled && config.clientId);

	const existing = db
		.select()
		.from(adapterCredentials)
		.where(eq(adapterCredentials.adapterId, 'ebay'))
		.get();

	if (existing) {
		db.update(adapterCredentials)
			.set({
				encryptedCredentialsJson: JSON.stringify(config),
				isConfigured,
				updatedAt: now
			})
			.where(eq(adapterCredentials.adapterId, 'ebay'))
			.run();
	} else {
		db.insert(adapterCredentials)
			.values({
				adapterId: 'ebay',
				encryptedCredentialsJson: JSON.stringify(config),
				isConfigured,
				updatedAt: now
			})
			.run();
	}

	return json(config);
};
