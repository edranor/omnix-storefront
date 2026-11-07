import { createHmac, createVerify, timingSafeEqual } from 'node:crypto';
import { json } from '@sveltejs/kit';

export const DEFAULT_DEV_API_KEY = 'omnix_sk_dev_default_token_256bit_0123456789abcdef';

function loadLocalEnvFiles(): void {
	try {
		if (typeof process.loadEnvFile === 'function') {
			try { process.loadEnvFile('.env'); } catch {}
			try { process.loadEnvFile('.env.local'); } catch {}
		}
	} catch {}
}

loadLocalEnvFiles();

export function getConfiguredApiKey(platformEnv?: Record<string, unknown>): string {
	loadLocalEnvFiles();
	const envKey =
		(platformEnv?.OMNIX_API_KEY as string | undefined) ||
		process.env.OMNIX_API_KEY ||
		DEFAULT_DEV_API_KEY;
	return envKey.trim();
}

export function verifyBearerToken(
	request: Request,
	platformEnv?: Record<string, unknown>
): { valid: boolean; errorResponse?: Response } {
	const authHeader = request.headers.get('authorization') || request.headers.get('Authorization');
	if (!authHeader || !authHeader.startsWith('Bearer ')) {
		return {
			valid: false,
			errorResponse: json(
				{ error: 'Unauthorized', message: 'Missing or malformed Authorization: Bearer <token> header' },
				{ status: 401 }
			)
		};
	}

	const providedToken = authHeader.slice('Bearer '.length).trim();
	const expectedToken = getConfiguredApiKey(platformEnv);

	const isProd = process.env.NODE_ENV === 'production';
	if (isProd && (!expectedToken || expectedToken === DEFAULT_DEV_API_KEY)) {
		return {
			valid: false,
			errorResponse: json(
				{ error: 'Service Unavailable', message: 'Production OMNIX_API_KEY is not configured on the server.' },
				{ status: 503 }
			)
		};
	}

	const providedBuf = Buffer.from(providedToken, 'utf8');
	const expectedBuf = Buffer.from(expectedToken, 'utf8');

	if (
		providedBuf.length !== expectedBuf.length ||
		!timingSafeEqual(providedBuf, expectedBuf)
	) {
		return {
			valid: false,
			errorResponse: json(
				{ error: 'Unauthorized', message: 'Invalid Bearer API token' },
				{ status: 401 }
			)
		};
	}

	return { valid: true };
}

export const DEFAULT_EBAY_WEBHOOK_SECRET = 'ebay_webhook_secret_omnix_default';

export function computeEbayWebhookHmac(rawBody: string, secret = getEbayWebhookSecret()): string {
	return createHmac('sha256', secret).update(rawBody, 'utf8').digest('base64');
}

export function getEbayWebhookSecret(platformEnv?: Record<string, unknown>): string {
	loadLocalEnvFiles();
	return (
		(platformEnv?.EBAY_WEBHOOK_PUBLIC_KEY as string | undefined) ||
		process.env.EBAY_WEBHOOK_PUBLIC_KEY ||
		DEFAULT_EBAY_WEBHOOK_SECRET
	);
}

export function verifyEbayWebhookSignature(
	rawBody: string,
	signatureHeader: string | null,
	platformEnv?: Record<string, unknown>
): boolean {
	if (!signatureHeader || !signatureHeader.trim()) {
		return false;
	}

	const secretOrPublicKey = getEbayWebhookSecret(platformEnv);
	if (process.env.NODE_ENV === 'production' && secretOrPublicKey === DEFAULT_EBAY_WEBHOOK_SECRET) {
		return false;
	}
	const cleanSig = signatureHeader.trim();

	// Support PEM public key verification if a PEM public key is configured
	if (secretOrPublicKey.includes('BEGIN PUBLIC KEY')) {
		try {
			let signatureB64 = cleanSig;
			// eBay X-EBAY-SIGNATURE may be a base64 JSON envelope {"signature":"..."} or direct base64
			try {
				const decoded = JSON.parse(Buffer.from(cleanSig, 'base64').toString('utf8'));
				if (decoded && typeof decoded.signature === 'string') {
					signatureB64 = decoded.signature;
				}
			} catch {
				// Use raw cleanSig as base64 signature
			}
			const verifier = createVerify('SHA256');
			verifier.update(rawBody, 'utf8');
			verifier.end();
			return verifier.verify(secretOrPublicKey, signatureB64, 'base64');
		} catch {
			return false;
		}
	}

	// Standard HMAC-SHA256 verification (direct base64 or base64 JSON {"signature":"..."})
	const expectedHmac = computeEbayWebhookHmac(rawBody, secretOrPublicKey);
	let candidateSig = cleanSig;
	try {
		const decoded = JSON.parse(Buffer.from(cleanSig, 'base64').toString('utf8'));
		if (decoded && typeof decoded.signature === 'string') {
			candidateSig = decoded.signature;
		}
	} catch {
		// Direct base64 signature string
	}

	const candidateBuf = Buffer.from(candidateSig, 'utf8');
	const expectedBuf = Buffer.from(expectedHmac, 'utf8');

	if (candidateBuf.length !== expectedBuf.length) {
		return false;
	}

	return timingSafeEqual(candidateBuf, expectedBuf);
}
