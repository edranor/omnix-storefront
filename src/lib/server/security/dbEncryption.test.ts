// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, beforeEach } from 'vitest';
import { getDb, resetDbForTesting, getStorefrontConfigPayload, ensureDefaultStorefrontConfig } from '$lib/server/db';
import * as schema from '$lib/server/db/schema';
import { isEncrypted, encryptPayload } from '$lib/server/security/encryption';
import { eq } from 'drizzle-orm';
import { PUT as storefrontPut } from '../../../routes/api/v1/storefront/+server';
import { GET as authKeysGet, POST as authKeysPost } from '../../../routes/api/v1/auth/keys/+server';
import {
	clearApiAuthRateLimits,
	getConfiguredApiKey,
	getConfiguredPulseApiKey,
	KEY_ROTATION_MAX_ATTEMPTS,
	verifyBearerToken
} from '$lib/server/auth/apiAuth';

describe('Database Configuration Encryption at Rest', () => {
	beforeEach(() => {
		resetDbForTesting();
		clearApiAuthRateLimits();
	});

	it('encrypts SMTP and Payment configurations with AES-256-GCM via PUT and decrypts on GET', async () => {
		const db = getDb();

		const request = new Request('https://omnix.local/api/v1/storefront', {
			method: 'PUT',
			headers: {
				Authorization: 'Bearer test-api-key',
				'Content-Type': 'application/json'
			},
			body: JSON.stringify({
				smtpConfig: {
					host: 'smtp-relay.brevo.com',
					port: 587,
					secure: false,
					user: 'admin@domain.com',
					pass: 'super-secret-smtp-password-999',
					from: 'Omnix Store <admin@domain.com>'
				},
				paymentMethods: {
					enableStripe: true,
					enablePaypal: true,
					enableInvoice: true,
					paypalClientId: 'paypal-client-id-abc',
					paypalClientSecret: 'super-secret-paypal-client-secret-xyz',
					stripePublishableKey: 'pk_live_123',
					stripeSecretKey: 'sk_live_secret_456'
				}
			})
		});

		const res = await storefrontPut({
			request,
			platform: { env: { OMNIX_API_KEY: 'test-api-key' } }
		} as any);

		expect(res.status).toBe(200);

		// Raw database check: verify columns in SQLite are AES-256-GCM encrypted
		const rawRow = db
			.select({
				smtpConfigJson: schema.storefrontConfig.smtpConfigJson,
				paymentMethodsJson: schema.storefrontConfig.paymentMethodsJson
			})
			.from(schema.storefrontConfig)
			.where(eq(schema.storefrontConfig.id, 1))
			.get()!;

		expect(rawRow.smtpConfigJson).not.toBeNull();
		expect(rawRow.paymentMethodsJson).not.toBeNull();
		expect(isEncrypted(rawRow.smtpConfigJson)).toBe(true);
		expect(isEncrypted(rawRow.paymentMethodsJson)).toBe(true);
		expect(rawRow.smtpConfigJson).not.toContain('super-secret-smtp-password-999');
		expect(rawRow.paymentMethodsJson).not.toContain('super-secret-paypal-client-secret-xyz');
		expect(rawRow.paymentMethodsJson).not.toContain('sk_live_secret_456');

		// Application read check: verify payload is transparently decrypted
		const payload = getStorefrontConfigPayload(db);
		expect(payload.smtpConfig?.pass).toBe('super-secret-smtp-password-999');
		expect(payload.smtpConfig?.host).toBe('smtp-relay.brevo.com');
		expect(payload.paymentMethods?.paypalClientSecret).toBe('super-secret-paypal-client-secret-xyz');
		expect(payload.paymentMethods?.stripeSecretKey).toBe('sk_live_secret_456');
	});

	it('automatically encrypts legacy unencrypted plaintext credentials on startup/migration', () => {
		const db = getDb();

		// Manually write unencrypted legacy plaintext into database
		db.update(schema.storefrontConfig)
			.set({
				smtpConfigJson: '{"host":"smtp.legacy.com","pass":"legacy-smtp-password"}',
				paymentMethodsJson: '{"paypalClientSecret":"legacy-paypal-secret"}'
			})
			.where(eq(schema.storefrontConfig.id, 1))
			.run();

		// Verify it starts as plaintext
		const before = db
			.select({
				smtpConfigJson: schema.storefrontConfig.smtpConfigJson,
				paymentMethodsJson: schema.storefrontConfig.paymentMethodsJson
			})
			.from(schema.storefrontConfig)
			.where(eq(schema.storefrontConfig.id, 1))
			.get()!;
		expect(isEncrypted(before.smtpConfigJson)).toBe(false);
		expect(isEncrypted(before.paymentMethodsJson)).toBe(false);

		// ensureDefaultStorefrontConfig triggers automatic migration
		ensureDefaultStorefrontConfig(db);

		// Verify it is now encrypted at rest in SQLite
		const after = db
			.select({
				smtpConfigJson: schema.storefrontConfig.smtpConfigJson,
				paymentMethodsJson: schema.storefrontConfig.paymentMethodsJson
			})
			.from(schema.storefrontConfig)
			.where(eq(schema.storefrontConfig.id, 1))
			.get()!;
		expect(isEncrypted(after.smtpConfigJson)).toBe(true);
		expect(isEncrypted(after.paymentMethodsJson)).toBe(true);
		expect(after.smtpConfigJson).not.toContain('legacy-smtp-password');
		expect(after.paymentMethodsJson).not.toContain('legacy-paypal-secret');

		// And getStorefrontConfigPayload reads it cleanly
		const payload = getStorefrontConfigPayload(db);
		expect(payload.smtpConfig?.pass).toBe('legacy-smtp-password');
		expect(payload.paymentMethods?.paypalClientSecret).toBe('legacy-paypal-secret');
	});

	it('encrypts rotated Storefront and Pulse API keys with AES-256-GCM while keeping existing encrypted configs decryptable', async () => {
		const db = getDb();
		const env = {
			OMNIX_API_KEY: 'env-fallback-admin-key-0123456789abcdef',
			PULSE_API_KEY: 'env-fallback-pulse-key-0123456789abcdef'
		};

		// Store encrypted SMTP and payment secrets before rotating keys
		const seedConfigReq = new Request('https://omnix.local/api/v1/storefront', {
			method: 'PUT',
			headers: {
				Authorization: `Bearer ${env.OMNIX_API_KEY}`,
				'Content-Type': 'application/json'
			},
			body: JSON.stringify({
				smtpConfig: {
					host: 'smtp.example.com',
					port: 587,
					user: 'shop@example.com',
					pass: 'smtp-secret-before-rotation'
				},
				paymentMethods: {
					enableStripe: true,
					enablePaypal: true,
					enableInvoice: true,
					stripeSecretKey: 'sk_test_before_rotation'
				}
			})
		});
		const seedRes = await storefrontPut({ request: seedConfigReq, platform: { env } } as any);
		expect(seedRes.status).toBe(200);

		// Rotate Pulse API Key via POST /api/v1/auth/keys
		const pulseRotateReq = new Request('https://omnix.local/api/v1/auth/keys', {
			method: 'POST',
			headers: {
				Authorization: `Bearer ${env.OMNIX_API_KEY}`,
				'Content-Type': 'application/json'
			},
			body: JSON.stringify({ target: 'pulse' })
		});
		const pulseRotateRes = await authKeysPost({ request: pulseRotateReq, platform: { env } } as any);
		expect(pulseRotateRes.status).toBe(200);
		const pulseRotateJson = await pulseRotateRes.json();
		expect(pulseRotateJson.rotated).toBe('pulse');
		expect(pulseRotateJson.pulseKeySource).toBe('database');
		expect(pulseRotateJson.pulseApiKey).toMatch(/^omnix_pk_[0-9a-f]{64}$/);

		// Rotate Storefront API Key via POST /api/v1/auth/keys
		const sfRotateReq = new Request('https://omnix.local/api/v1/auth/keys', {
			method: 'POST',
			headers: {
				Authorization: `Bearer ${env.OMNIX_API_KEY}`,
				'Content-Type': 'application/json'
			},
			body: JSON.stringify({ target: 'storefront' })
		});
		const sfRotateRes = await authKeysPost({ request: sfRotateReq, platform: { env } } as any);
		expect(sfRotateRes.status).toBe(200);
		const sfRotateJson = await sfRotateRes.json();
		expect(sfRotateJson.rotated).toBe('storefront');
		expect(sfRotateJson.storefrontKeySource).toBe('database');
		expect(sfRotateJson.storefrontApiKey).toMatch(/^omnix_sk_[0-9a-f]{64}$/);

		// Raw database check: verify both keys are AES-256-GCM encrypted in SQLite
		const rawRow = db
			.select({
				storefrontApiKeyEncrypted: schema.storefrontConfig.storefrontApiKeyEncrypted,
				pulseApiKeyEncrypted: schema.storefrontConfig.pulseApiKeyEncrypted
			})
			.from(schema.storefrontConfig)
			.where(eq(schema.storefrontConfig.id, 1))
			.get()!;

		expect(isEncrypted(rawRow.storefrontApiKeyEncrypted)).toBe(true);
		expect(isEncrypted(rawRow.pulseApiKeyEncrypted)).toBe(true);
		expect(rawRow.storefrontApiKeyEncrypted).not.toContain(sfRotateJson.storefrontApiKey);
		expect(rawRow.pulseApiKeyEncrypted).not.toContain(pulseRotateJson.pulseApiKey);

		// DB-stored keys immediately override .env fallback keys
		expect(getConfiguredApiKey(env)).toBe(sfRotateJson.storefrontApiKey);
		expect(getConfiguredPulseApiKey(env)).toBe(pulseRotateJson.pulseApiKey);

		// Existing encrypted SMTP & Payment secrets remain intact and decryptable after Storefront API key rotation
		const payloadAfterRotation = getStorefrontConfigPayload(db);
		expect(payloadAfterRotation.smtpConfig?.pass).toBe('smtp-secret-before-rotation');
		expect(payloadAfterRotation.paymentMethods?.stripeSecretKey).toBe('sk_test_before_rotation');
	});

	it('supports auto-rotation grace windows with encrypted previous key and expiration', async () => {
		clearApiAuthRateLimits();
		const db = getDb();
		const env = { OMNIX_API_KEY: 'bootstrap-admin-key-0123456789abcdef' };

		// 1. Reject invalid graceSeconds
		const badRes = await authKeysPost({
			request: new Request('https://omnix.local/api/v1/auth/keys', {
				method: 'POST',
				headers: {
					Authorization: `Bearer ${env.OMNIX_API_KEY}`,
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({ target: 'storefront', graceSeconds: 99999 })
			}),
			platform: { env }
		} as any);
		expect(badRes.status).toBe(400);

		// 2. Rotate with a 300s grace window
		const rotateRes = await authKeysPost({
			request: new Request('https://omnix.local/api/v1/auth/keys', {
				method: 'POST',
				headers: {
					Authorization: `Bearer ${env.OMNIX_API_KEY}`,
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({ target: 'storefront', graceSeconds: 300 })
			}),
			platform: { env }
		} as any);
		expect(rotateRes.status).toBe(200);
		const rotateJson = await rotateRes.json();
		expect(rotateJson.rotated).toBe('storefront');
		expect(rotateJson.rotatedAt).toBeTruthy();
		expect(rotateJson.graceUntil).toBeTruthy();
		expect(Date.parse(rotateJson.graceUntil)).toBeGreaterThan(Date.now());

		// Previous key is stored encrypted at rest
		const rawRow = db
			.select({
				previousEncrypted: schema.storefrontConfig.storefrontApiKeyPreviousEncrypted,
				graceUntil: schema.storefrontConfig.storefrontApiKeyGraceUntil
			})
			.from(schema.storefrontConfig)
			.where(eq(schema.storefrontConfig.id, 1))
			.get()!;
		expect(isEncrypted(rawRow.previousEncrypted)).toBe(true);
		expect(rawRow.previousEncrypted).not.toContain(env.OMNIX_API_KEY);

		// Both new key and previous key are accepted during grace window
		expect(
			verifyBearerToken(
				new Request('https://omnix.local/api/v1/auth/keys', {
					headers: { Authorization: `Bearer ${rotateJson.storefrontApiKey}` }
				}),
				env
			).valid
		).toBe(true);
		expect(
			verifyBearerToken(
				new Request('https://omnix.local/api/v1/auth/keys', {
					headers: { Authorization: `Bearer ${env.OMNIX_API_KEY}` }
				}),
				env
			).valid
		).toBe(true);

		// GET /api/v1/auth/keys exposes rotatedAt and active graceUntil
		const statusRes = await authKeysGet({
			request: new Request('https://omnix.local/api/v1/auth/keys', {
				headers: { Authorization: `Bearer ${rotateJson.storefrontApiKey}` }
			}),
			url: new URL('https://omnix.local/api/v1/auth/keys'),
			platform: { env }
		} as any);
		expect(statusRes.status).toBe(200);
		const statusJson = await statusRes.json();
		expect(statusJson.storefrontKeyRotatedAt).toBe(rotateJson.rotatedAt);
		expect(statusJson.storefrontKeyGraceUntil).toBe(rotateJson.graceUntil);

		// 3. Once graceUntil expires, previous key is rejected while new key remains valid
		db.update(schema.storefrontConfig)
			.set({ storefrontApiKeyGraceUntil: new Date(Date.now() - 1000).toISOString() })
			.where(eq(schema.storefrontConfig.id, 1))
			.run();

		expect(
			verifyBearerToken(
				new Request('https://omnix.local/api/v1/auth/keys', {
					headers: { Authorization: `Bearer ${env.OMNIX_API_KEY}` }
				}),
				env
			).valid
		).toBe(false);
		expect(
			verifyBearerToken(
				new Request('https://omnix.local/api/v1/auth/keys', {
					headers: { Authorization: `Bearer ${rotateJson.storefrontApiKey}` }
				}),
				env
			).valid
		).toBe(true);

		// Expired grace key & timestamp are lazily purged from SQLite
		const purgedRow = db
			.select({
				previousEncrypted: schema.storefrontConfig.storefrontApiKeyPreviousEncrypted,
				graceUntil: schema.storefrontConfig.storefrontApiKeyGraceUntil
			})
			.from(schema.storefrontConfig)
			.where(eq(schema.storefrontConfig.id, 1))
			.get()!;
		expect(purgedRow.previousEncrypted).toBeNull();
		expect(purgedRow.graceUntil).toBeNull();

		// 4. Rotating with graceSeconds: null (as emitted by Kotlin explicitNulls) clears previous key immediately
		const immediateRotateRes = await authKeysPost({
			request: new Request('https://omnix.local/api/v1/auth/keys', {
				method: 'POST',
				headers: {
					Authorization: `Bearer ${rotateJson.storefrontApiKey}`,
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({ target: 'storefront', newKey: null, graceSeconds: null })
			}),
			platform: { env }
		} as any);
		expect(immediateRotateRes.status).toBe(200);
		const immediateJson = await immediateRotateRes.json();
		expect(immediateJson.graceUntil).toBeNull();
		expect(
			verifyBearerToken(
				new Request('https://omnix.local/api/v1/auth/keys', {
					headers: { Authorization: `Bearer ${rotateJson.storefrontApiKey}` }
				}),
				env
			).valid
		).toBe(false);

		// 5. Pulse rotation accepts graceSeconds: null, rejects non-null graceSeconds
		const pulseNullGraceRes = await authKeysPost({
			request: new Request('https://omnix.local/api/v1/auth/keys', {
				method: 'POST',
				headers: {
					Authorization: `Bearer ${immediateJson.storefrontApiKey}`,
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({ target: 'pulse', newKey: null, graceSeconds: null })
			}),
			platform: { env }
		} as any);
		expect(pulseNullGraceRes.status).toBe(200);

		const pulseWithGraceRes = await authKeysPost({
			request: new Request('https://omnix.local/api/v1/auth/keys', {
				method: 'POST',
				headers: {
					Authorization: `Bearer ${immediateJson.storefrontApiKey}`,
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({ target: 'pulse', graceSeconds: 60 })
			}),
			platform: { env }
		} as any);
		expect(pulseWithGraceRes.status).toBe(400);
	});

	it('rejects grace-period keys on /api/v1/auth/keys GET and POST while allowing normal API calls', async () => {
		const env = { OMNIX_API_KEY: 'bootstrap-admin-key-0123456789abcdef' };

		// Rotate with a 300s grace window
		const rotateRes = await authKeysPost({
			request: new Request('https://omnix.local/api/v1/auth/keys', {
				method: 'POST',
				headers: {
					Authorization: `Bearer ${env.OMNIX_API_KEY}`,
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({ target: 'storefront', graceSeconds: 300 })
			}),
			platform: { env },
			getClientAddress: () => '10.0.0.10'
		} as any);
		expect(rotateRes.status).toBe(200);
		const { storefrontApiKey: newKey } = await rotateRes.json();

		// Old key is still valid for normal API endpoints during grace window
		expect(
			verifyBearerToken(
				new Request('https://omnix.local/api/v1/storefront', {
					headers: { Authorization: `Bearer ${env.OMNIX_API_KEY}` }
				}),
				env,
				'10.0.0.10'
			).valid
		).toBe(true);

		// Old key is REJECTED on POST /api/v1/auth/keys (cannot hijack rotation)
		const graceRotateRes = await authKeysPost({
			request: new Request('https://omnix.local/api/v1/auth/keys', {
				method: 'POST',
				headers: {
					Authorization: `Bearer ${env.OMNIX_API_KEY}`,
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({ target: 'storefront' })
			}),
			platform: { env },
			getClientAddress: () => '10.0.0.10'
		} as any);
		expect(graceRotateRes.status).toBe(401);

		// Old key is REJECTED on GET /api/v1/auth/keys
		const graceGetRes = await authKeysGet({
			request: new Request('https://omnix.local/api/v1/auth/keys', {
				headers: { Authorization: `Bearer ${env.OMNIX_API_KEY}` }
			}),
			url: new URL('https://omnix.local/api/v1/auth/keys'),
			platform: { env },
			getClientAddress: () => '10.0.0.10'
		} as any);
		expect(graceGetRes.status).toBe(401);

		// Active key remains untouched and accepted on GET /api/v1/auth/keys
		expect(getConfiguredApiKey(env)).toBe(newKey);
		const activeGetRes = await authKeysGet({
			request: new Request('https://omnix.local/api/v1/auth/keys', {
				headers: { Authorization: `Bearer ${newKey}` }
			}),
			url: new URL('https://omnix.local/api/v1/auth/keys'),
			platform: { env },
			getClientAddress: () => '10.0.0.10'
		} as any);
		expect(activeGetRes.status).toBe(200);
	});

	it('rate-limits excessive API key rotations per client address', async () => {
		const env = { OMNIX_API_KEY: 'bootstrap-admin-key-0123456789abcdef' };
		let currentKey = env.OMNIX_API_KEY;

		for (let i = 0; i < KEY_ROTATION_MAX_ATTEMPTS; i++) {
			const res = await authKeysPost({
				request: new Request('https://omnix.local/api/v1/auth/keys', {
					method: 'POST',
					headers: {
						Authorization: `Bearer ${currentKey}`,
						'Content-Type': 'application/json'
					},
					body: JSON.stringify({ target: 'storefront' })
				}),
				platform: { env },
				getClientAddress: () => '10.0.0.50'
			} as any);
			expect(res.status).toBe(200);
			const body = await res.json();
			currentKey = body.storefrontApiKey;
		}

		// Next rotation from the same client IP is rate-limited (429)
		const blockedRes = await authKeysPost({
			request: new Request('https://omnix.local/api/v1/auth/keys', {
				method: 'POST',
				headers: {
					Authorization: `Bearer ${currentKey}`,
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({ target: 'storefront' })
			}),
			platform: { env },
			getClientAddress: () => '10.0.0.50'
		} as any);
		expect(blockedRes.status).toBe(429);
		expect(getConfiguredApiKey(env)).toBe(currentKey);

		// A different client IP is tracked independently
		const otherIpRes = await authKeysPost({
			request: new Request('https://omnix.local/api/v1/auth/keys', {
				method: 'POST',
				headers: {
					Authorization: `Bearer ${currentKey}`,
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({ target: 'storefront' })
			}),
			platform: { env },
			getClientAddress: () => '10.0.0.51'
		} as any);
		expect(otherIpRes.status).toBe(200);
	});
});
