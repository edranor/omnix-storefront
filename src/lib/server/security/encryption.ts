// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import { isTestEnvironment } from '../utils/runtimeEnv';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12; // Standard 96-bit IV for AES-GCM
const AUTH_TAG_LENGTH = 16;
const PREFIX_V1 = 'enc:v1:';
const PREFIX_V2 = 'enc:v2:';
const FALLBACK_DEV_SECRET = 'omnix-storefront-internal-encryption-key-v1';
const MIN_PRODUCTION_SECRET_LENGTH = 32;
const HKDF_SALT = 'omnix-storefront-kek-salt-v2';
const HKDF_INFO = 'omnix-storefront-db-aes-256-gcm-v2';

function isProductionRuntime(): boolean {
	return process.env.NODE_ENV === 'production' && !isTestEnvironment();
}

export function assertEncryptionSecretConfigured(): string {
	const dedicated = process.env.STOREFRONT_SECRET_KEY?.trim();
	if (isProductionRuntime()) {
		if (
			!dedicated ||
			dedicated.length < MIN_PRODUCTION_SECRET_LENGTH ||
			dedicated === FALLBACK_DEV_SECRET
		) {
			throw new Error(
				`[Security] STOREFRONT_SECRET_KEY must be set to a strong secret (at least ${MIN_PRODUCTION_SECRET_LENGTH} characters) in production.`
			);
		}
		return dedicated;
	}
	return dedicated || process.env.OMNIX_API_KEY?.trim() || FALLBACK_DEV_SECRET;
}

function getCandidateSecrets(): string[] {
	if (isProductionRuntime()) {
		const primary = assertEncryptionSecretConfigured();
		const raw = [primary, process.env.OMNIX_API_KEY?.trim()].filter((s): s is string => Boolean(s));
		return [...new Set(raw)];
	}
	const raw = [
		process.env.STOREFRONT_SECRET_KEY?.trim(),
		process.env.OMNIX_API_KEY?.trim(),
		FALLBACK_DEV_SECRET
	].filter((s): s is string => Boolean(s));
	return [...new Set(raw)];
}

function getPrimarySecret(): string {
	return assertEncryptionSecretConfigured();
}

function deriveV2Key(secret: string): Buffer {
	return Buffer.from(hkdfSync('sha256', secret, HKDF_SALT, HKDF_INFO, 32));
}

function deriveV1Key(secret: string): Buffer {
	return createHash('sha256').update(secret).digest();
}

function tryDecryptWithKey(iv: Buffer, authTag: Buffer, ciphertextHex: string, key: Buffer): string | null {
	const decipher = createDecipheriv(ALGORITHM, key, iv);
	decipher.setAuthTag(authTag);
	let decrypted = decipher.update(ciphertextHex, 'hex', 'utf8');
	decrypted += decipher.final('utf8');
	return decrypted;
}

/**
 * Encrypts a plaintext string using AES-256-GCM with an HKDF-derived 256-bit key.
 * Output format: enc:v2:<iv_hex>:<auth_tag_hex>:<ciphertext_hex>
 */
export function encryptPayload(plaintext: string | null | undefined): string | null {
	if (!plaintext) return null;
	// If already encrypted, return as-is
	if (plaintext.startsWith(PREFIX_V2) || plaintext.startsWith(PREFIX_V1)) return plaintext;

	const key = deriveV2Key(getPrimarySecret());
	const iv = randomBytes(IV_LENGTH);
	const cipher = createCipheriv(ALGORITHM, key, iv);
	let ciphertext = cipher.update(plaintext, 'utf8', 'hex');
	ciphertext += cipher.final('hex');
	const authTag = cipher.getAuthTag();

	return `${PREFIX_V2}${iv.toString('hex')}:${authTag.toString('hex')}:${ciphertext}`;
}

/**
 * Decrypts an AES-256-GCM encrypted string (supporting both enc:v2: HKDF and legacy enc:v1: SHA-256).
 * Gracefully handles legacy unencrypted plaintext.
 */
export function decryptPayload(stored: string | null | undefined): string | null {
	if (!stored) return null;
	const isV2 = stored.startsWith(PREFIX_V2);
	const isV1 = stored.startsWith(PREFIX_V1);
	if (!isV2 && !isV1) {
		// Legacy unencrypted plaintext fallback
		return stored;
	}

	const prefixLen = isV2 ? PREFIX_V2.length : PREFIX_V1.length;
	const parts = stored.slice(prefixLen).split(':');
	if (parts.length !== 3) return stored;

	const [ivHex, authTagHex, ciphertextHex] = parts;
	const iv = Buffer.from(ivHex, 'hex');
	const authTag = Buffer.from(authTagHex, 'hex');

	if (authTag.length !== AUTH_TAG_LENGTH) {
		console.warn('[Security] Invalid auth tag length during decryption');
		return null;
	}

	let lastErr: unknown = null;
	for (const secret of getCandidateSecrets()) {
		try {
			const key = isV2 ? deriveV2Key(secret) : deriveV1Key(secret);
			return tryDecryptWithKey(iv, authTag, ciphertextHex, key);
		} catch (err) {
			lastErr = err;
		}
	}

	console.error('[Security] Failed to decrypt payload with AES-256-GCM:', lastErr);
	return null;
}

/**
 * Helper to check if a stored value is already encrypted.
 */
export function isEncrypted(value: string | null | undefined): boolean {
	return (
		typeof value === 'string' &&
		(value.startsWith(PREFIX_V2) || value.startsWith(PREFIX_V1))
	);
}
