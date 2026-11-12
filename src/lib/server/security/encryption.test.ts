import { describe, it, expect } from 'vitest';
import { encryptPayload, decryptPayload, isEncrypted } from './encryption';

describe('AES-256-GCM Encryption Service', () => {
	it('encrypts plaintext with enc:v1: prefix and decrypts back correctly', () => {
		const secretData = JSON.stringify({
			user: 'admin@example.com',
			pass: 'super-secret-password-1234'
		});

		const encrypted = encryptPayload(secretData);
		expect(encrypted).not.toBeNull();
		expect(encrypted?.startsWith('enc:v1:')).toBe(true);
		expect(encrypted).not.toContain('super-secret-password-1234');
		expect(isEncrypted(encrypted)).toBe(true);

		const decrypted = decryptPayload(encrypted);
		expect(decrypted).toBe(secretData);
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
