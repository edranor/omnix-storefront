import { describe, it, expect, beforeEach, vi } from 'vitest';
import { resetDbForTesting } from '$lib/server/db';
import { GET as getEbayConfig, PUT as putEbayConfig } from '../src/routes/api/v1/adapters/ebay/config/+server';
import { POST as verifyEbayConfig } from '../src/routes/api/v1/adapters/ebay/verify/+server';
import { getConfiguredApiKey } from '$lib/server/auth/apiAuth';

describe('eBay Adapter Endpoints', () => {
	const token = getConfiguredApiKey();

	beforeEach(() => {
		resetDbForTesting();
	});

	it('returns default eBay config when not yet saved', async () => {
		const req = new Request('http://localhost/api/v1/adapters/ebay/config', {
			headers: { Authorization: `Bearer ${token}` }
		});
		const res = await getEbayConfig({ request: req } as any);
		expect(res.status).toBe(200);
		const data = await res.json();
		expect(data.environment).toBe('SANDBOX');
		expect(data.enabled).toBe(false);
		expect(data.marketplaceId).toBe('EBAY_GB');
	});

	it('saves and updates eBay config via PUT', async () => {
		const payload = {
			enabled: true,
			environment: 'SANDBOX',
			marketplaceId: 'EBAY_GB',
			clientId: 'RobertSc-Omnix-SBX-3bc856430-927a4d50',
			devId: '20b45e07-e0b4-43c5-b546-5e961955787c',
			clientSecret: 'SBX-bc8564301c49-fe3e-4ef1-928c-7395',
			ruName: 'test-ru-name',
			merchantLocationKey: 'DEFAULT_UK'
		};

		const putReq = new Request('http://localhost/api/v1/adapters/ebay/config', {
			method: 'PUT',
			headers: {
				Authorization: `Bearer ${token}`,
				'Content-Type': 'application/json'
			},
			body: JSON.stringify(payload)
		});

		const putRes = await putEbayConfig({ request: putReq } as any);
		expect(putRes.status).toBe(200);
		const putData = await putRes.json();
		expect(putData.clientId).toBe(payload.clientId);
		expect(putData.enabled).toBe(true);

		// Now fetch via GET and verify persistence
		const getReq = new Request('http://localhost/api/v1/adapters/ebay/config', {
			headers: { Authorization: `Bearer ${token}` }
		});
		const getRes = await getEbayConfig({ request: getReq } as any);
		const getData = await getRes.json();
		expect(getData.clientId).toBe(payload.clientId);
		expect(getData.clientSecret).toBe(payload.clientSecret);
		expect(getData.enabled).toBe(true);
	});

	it('verifies eBay credentials with mock fetch', async () => {
		const originalFetch = global.fetch;
		global.fetch = vi.fn().mockResolvedValue({
			ok: true,
			json: async () => ({ access_token: 'mock_token_123', token_type: 'Application Access Token' })
		} as any);

		try {
			const req = new Request('http://localhost/api/v1/adapters/ebay/verify', {
				method: 'POST',
				headers: {
					Authorization: `Bearer ${token}`,
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({
					environment: 'SANDBOX',
					marketplaceId: 'EBAY_GB',
					clientId: 'test-client-id',
					clientSecret: 'test-secret'
				})
			});

			const res = await verifyEbayConfig({ request: req } as any);
			expect(res.status).toBe(200);
			const data = await res.json();
			expect(data.ok).toBe(true);
			expect(data.environment).toBe('SANDBOX');
		} finally {
			global.fetch = originalFetch;
		}
	});
});
