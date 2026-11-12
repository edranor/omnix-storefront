import { describe, it, expect, beforeEach } from 'vitest';
import { getDb, resetDbForTesting, getStorefrontConfigPayload, ensureDefaultStorefrontConfig } from '$lib/server/db';
import * as schema from '$lib/server/db/schema';
import { isEncrypted, encryptPayload } from '$lib/server/security/encryption';
import { eq } from 'drizzle-orm';
import { PUT as storefrontPut } from '../../../routes/api/v1/storefront/+server';

describe('Database Configuration Encryption at Rest', () => {
	beforeEach(() => {
		resetDbForTesting();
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
});
