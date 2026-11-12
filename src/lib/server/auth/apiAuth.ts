import { timingSafeEqual } from 'node:crypto';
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

export function getConfiguredPulseApiKey(platformEnv?: Record<string, unknown>): string | undefined {
	loadLocalEnvFiles();
	const key =
		(platformEnv?.PULSE_API_KEY as string | undefined) ||
		process.env.PULSE_API_KEY;
	return key?.trim() || undefined;
}

function safeCompareTokens(provided: string, expected: string): boolean {
	const providedBuf = Buffer.from(provided, 'utf8');
	const expectedBuf = Buffer.from(expected, 'utf8');
	if (providedBuf.length !== expectedBuf.length) {
		return false;
	}
	return timingSafeEqual(providedBuf, expectedBuf);
}

export function verifyBearerToken(
	request: Request,
	platformEnv?: Record<string, unknown>,
	options?: { allowPulseToken?: boolean }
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

	if (safeCompareTokens(providedToken, expectedToken)) {
		return { valid: true };
	}

	if (options?.allowPulseToken) {
		const pulseToken = getConfiguredPulseApiKey(platformEnv);
		if (pulseToken && safeCompareTokens(providedToken, pulseToken)) {
			return { valid: true };
		}
	}

	return {
		valid: false,
		errorResponse: json(
			{ error: 'Unauthorized', message: 'Invalid Bearer API token' },
			{ status: 401 }
		)
	};
}
