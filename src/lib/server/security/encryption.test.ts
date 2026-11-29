// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import {
	encryptPayload,
	decryptPayload,
	isEncrypted,
	assertEncryptionSecretConfigured
} from './encryption';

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

	describe('production enforcement', () => {
		function withProductionEnv(
			overrides: { STOREFRONT_SECRET_KEY?: string; OMNIX_API_KEY?: string },
			fn: () => void
		) {
			const origNodeEnv = process.env.NODE_ENV;
			const origVitest = process.env.VITEST;
			const origSecret = process.env.STOREFRONT_SECRET_KEY;
			const origApiKey = process.env.OMNIX_API_KEY;
			try {
				process.env.NODE_ENV = 'production';
				delete process.env.VITEST;
				if (overrides.STOREFRONT_SECRET_KEY === undefined) delete process.env.STOREFRONT_SECRET_KEY;
				else process.env.STOREFRONT_SECRET_KEY = overrides.STOREFRONT_SECRET_KEY;
				if (overrides.OMNIX_API_KEY === undefined) delete process.env.OMNIX_API_KEY;
				else process.env.OMNIX_API_KEY = overrides.OMNIX_API_KEY;
				fn();
			} finally {
				if (origNodeEnv === undefined) delete process.env.NODE_ENV;
				else process.env.NODE_ENV = origNodeEnv;
				if (origVitest === undefined) delete process.env.VITEST;
				else process.env.VITEST = origVitest;
				if (origSecret === undefined) delete process.env.STOREFRONT_SECRET_KEY;
				else process.env.STOREFRONT_SECRET_KEY = origSecret;
				if (origApiKey === undefined) delete process.env.OMNIX_API_KEY;
				else process.env.OMNIX_API_KEY = origApiKey;
			}
		}

		it('throws in production when STOREFRONT_SECRET_KEY is missing even if OMNIX_API_KEY is set', () => {
			withProductionEnv({ OMNIX_API_KEY: 'a-very-long-api-key-that-is-over-32-chars' }, () => {
				expect(() => assertEncryptionSecretConfigured()).toThrow(/STOREFRONT_SECRET_KEY/);
				expect(() => encryptPayload('secret')).toThrow(/STOREFRONT_SECRET_KEY/);
			});
		});

		it('throws in production when STOREFRONT_SECRET_KEY is shorter than 32 characters', () => {
			withProductionEnv({ STOREFRONT_SECRET_KEY: 'too-short-secret' }, () => {
				expect(() => assertEncryptionSecretConfigured()).toThrow(/32 characters/);
				expect(() => encryptPayload('secret')).toThrow(/32 characters/);
			});
		});

		it('does not accept the hardcoded dev fallback key for decryption in production', () => {
			// Encrypt in test/dev mode with no keys set -> uses FALLBACK_DEV_SECRET
			const origSecret = process.env.STOREFRONT_SECRET_KEY;
			const origApiKey = process.env.OMNIX_API_KEY;
			let devEncrypted: string;
			try {
				delete process.env.STOREFRONT_SECRET_KEY;
				delete process.env.OMNIX_API_KEY;
				devEncrypted = encryptPayload('dev-only-secret')!;
			} finally {
				if (origSecret === undefined) delete process.env.STOREFRONT_SECRET_KEY;
				else process.env.STOREFRONT_SECRET_KEY = origSecret;
				if (origApiKey === undefined) delete process.env.OMNIX_API_KEY;
				else process.env.OMNIX_API_KEY = origApiKey;
			}

			withProductionEnv(
				{ STOREFRONT_SECRET_KEY: 'prod_secret_key_that_is_at_least_32_characters_long' },
				() => {
					expect(decryptPayload(devEncrypted)).toBeNull();
					const prodEncrypted = encryptPayload('prod-secret')!;
					expect(decryptPayload(prodEncrypted)).toBe('prod-secret');
				}
			);
		});
	});
});
