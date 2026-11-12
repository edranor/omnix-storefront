import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12; // Standard 96-bit IV for AES-GCM
const AUTH_TAG_LENGTH = 16;
const PREFIX = 'enc:v1:';

/**
 * Derives a consistent 256-bit encryption key from server secrets.
 */
function getEncryptionKey(): Buffer {
	const secret =
		process.env.STOREFRONT_SECRET_KEY ||
		process.env.OMNIX_API_KEY ||
		'omnix-storefront-internal-encryption-key-v1';
	return createHash('sha256').update(secret).digest();
}

/**
 * Encrypts a plaintext string using AES-256-GCM.
 * Output format: enc:v1:<iv_hex>:<auth_tag_hex>:<ciphertext_hex>
 */
export function encryptPayload(plaintext: string | null | undefined): string | null {
	if (!plaintext) return null;
	// If already encrypted, return as-is
	if (plaintext.startsWith(PREFIX)) return plaintext;

	const key = getEncryptionKey();
	const iv = randomBytes(IV_LENGTH);
	const cipher = createCipheriv(ALGORITHM, key, iv);
	let ciphertext = cipher.update(plaintext, 'utf8', 'hex');
	ciphertext += cipher.final('hex');
	const authTag = cipher.getAuthTag();

	return `${PREFIX}${iv.toString('hex')}:${authTag.toString('hex')}:${ciphertext}`;
}

/**
 * Decrypts an AES-256-GCM encrypted string.
 * Gracefully handles legacy unencrypted plaintext.
 */
export function decryptPayload(stored: string | null | undefined): string | null {
	if (!stored) return null;
	if (!stored.startsWith(PREFIX)) {
		// Legacy unencrypted plaintext fallback
		return stored;
	}

	try {
		const parts = stored.slice(PREFIX.length).split(':');
		if (parts.length !== 3) return stored;

		const [ivHex, authTagHex, ciphertextHex] = parts;
		const key = getEncryptionKey();
		const iv = Buffer.from(ivHex, 'hex');
		const authTag = Buffer.from(authTagHex, 'hex');

		if (authTag.length !== AUTH_TAG_LENGTH) {
			console.warn('[Security] Invalid auth tag length during decryption');
			return null;
		}

		const decipher = createDecipheriv(ALGORITHM, key, iv);
		decipher.setAuthTag(authTag);
		let decrypted = decipher.update(ciphertextHex, 'hex', 'utf8');
		decrypted += decipher.final('utf8');
		return decrypted;
	} catch (err) {
		console.error('[Security] Failed to decrypt payload with AES-256-GCM:', err);
		return null;
	}
}

/**
 * Helper to check if a stored value is already encrypted.
 */
export function isEncrypted(value: string | null | undefined): boolean {
	return typeof value === 'string' && value.startsWith(PREFIX);
}
