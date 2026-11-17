import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import { encryptPayload, decryptPayload, isEncrypted } from './encryption';

describe('AES-256-GCM Encryption Service', () => {
	it('encrypts plaintext with enc:v2: HKDF prefix and decrypts back correctly', () => {
		const secretData = JSON.stringify({
			user: 'admin@example.com',
			pass: 'super-secret-password-1234'
		});

		const encrypted = encryptPayload(secretData);
		expect(encrypted).not.toBeNull();
		expect(encrypted?.startsWith('enc:v2:')).toBe(true);
		expect(encrypted).not.toContain('super-secret-password-1234');
		expect(isEncrypted(encrypted)).toBe(true);

		const decrypted = decryptPayload(encrypted);
		expect(decrypted).toBe(secretData);
	});

	it('decrypts legacy enc:v1: payloads even when STOREFRONT_SECRET_KEY is introduced', () => {
		const origSecret = process.env.STOREFRONT_SECRET_KEY;
		const origApiKey = process.env.OMNIX_API_KEY;
		try {
			const legacyApiKey = 'legacy_omnix_api_key_for_v1_test';
			process.env.OMNIX_API_KEY = legacyApiKey;
			delete process.env.STOREFRONT_SECRET_KEY;

			const key = createHash('sha256').update(legacyApiKey).digest();
			const iv = randomBytes(12);
			const cipher = createCipheriv('aes-256-gcm', key, iv);
			let ct = cipher.update('legacy-v1-secret', 'utf8', 'hex');
			ct += cipher.final('hex');
			const tag = cipher.getAuthTag().toString('hex');
			const legacyEncrypted = `enc:v1:${iv.toString('hex')}:${tag}:${ct}`;

			process.env.STOREFRONT_SECRET_KEY = 'new_dedicated_hkdf_storefront_secret';
			expect(isEncrypted(legacyEncrypted)).toBe(true);
			expect(decryptPayload(legacyEncrypted)).toBe('legacy-v1-secret');
		} finally {
			if (origSecret === undefined) delete process.env.STOREFRONT_SECRET_KEY;
			else process.env.STOREFRONT_SECRET_KEY = origSecret;
			if (origApiKey === undefined) delete process.env.OMNIX_API_KEY;
			else process.env.OMNIX_API_KEY = origApiKey;
		}
	});

	it('gracefully returns legacy plaintext if not prefixed with enc:v1:', () => {
		const legacyPlaintext = '{"host":"smtp.example.com","port":587}';
		expect(isEncrypted(legacyPlaintext)).toBe(false);
		expect(decryptPayload(legacyPlaintext)).toBe(legacyPlaintext);
	});

	it('returns null or handles null/undefined inputs', () => {
		expect(encryptPayload(null)).toBeNull();
		expect(encryptPayload(undefined)).toBeNull();
		expect(decryptPayload(null)).toBeNull();
		expect(decryptPayload(undefined)).toBeNull();
	});

	it('fails decryption and returns null if ciphertext is tampered with', () => {
		const encrypted = encryptPayload('sensitive-payload')!;
		const parts = encrypted.split(':');
		// Tamper with the ciphertext component
		parts[3] = 'ff' + parts[3].slice(2);
		const tampered = parts.join(':');

		expect(decryptPayload(tampered)).toBeNull();
	});

	it('does not re-encrypt already encrypted payloads', () => {
		const encrypted = encryptPayload('hello-world')!;
		const doubleEncrypted = encryptPayload(encrypted);
		expect(doubleEncrypted).toBe(encrypted);
	});
});
