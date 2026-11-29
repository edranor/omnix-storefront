// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { randomBytes, timingSafeEqual } from 'node:crypto';
import { json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { ensureDefaultStorefrontConfig, getDb } from '$lib/server/db';
import { storefrontConfig } from '$lib/server/db/schema';
import { decryptPayload, encryptPayload } from '$lib/server/security/encryption';
import { SlidingWindowRateLimiter } from '$lib/server/utils/rateLimiter';

const BEARER_FAIL_MAX_ATTEMPTS = 20;
const BEARER_FAIL_WINDOW_MS = 15 * 60 * 1000;
const failedBearerLimiter = new SlidingWindowRateLimiter({
	pruneThreshold: 1000,
	maxEntries: 5000
});

export const KEY_ROTATION_MAX_ATTEMPTS = 5;
const KEY_ROTATION_WINDOW_MS = 15 * 60 * 1000;
const keyRotationLimiter = new SlidingWindowRateLimiter({
	pruneThreshold: 200,
	maxEntries: 1000,
	bypassInTestEnv: false
});

export function clearApiAuthRateLimits(): void {
	failedBearerLimiter.clear();
	keyRotationLimiter.clear();
}

export function checkKeyRotationRateLimit(request: Request, clientIp?: string): Response | null {
	const rateKey = getBearerClientKey(request, 'key_rotation', clientIp);
	if (!keyRotationLimiter.check(rateKey, KEY_ROTATION_MAX_ATTEMPTS, KEY_ROTATION_WINDOW_MS)) {
		return json(
			{
				error: 'Too Many Requests',
				message: 'Too many API key rotation requests. Please wait 15 minutes.'
			},
			{ status: 429, headers: { 'Cache-Control': 'no-store' } }
		);
	}
	return null;
}

function getBearerClientKey(request: Request, scope: string, clientIp?: string): string {
	if (clientIp && clientIp.trim()) {
		return `${scope}:${clientIp.trim()}`;
	}
	const xff = request.headers.get('x-forwarded-for');
	if (xff) {
		const parts = xff
			.split(',')
			.map((p) => p.trim())
			.filter(Boolean);
		if (parts.length > 0) {
			const parsedDepth = Number.parseInt(process.env.XFF_DEPTH || '1', 10);
			const xffDepth = Number.isFinite(parsedDepth) && parsedDepth >= 1 ? parsedDepth : 1;
			const ip = parts[Math.max(0, parts.length - xffDepth)];
			return `${scope}:${ip}`;
		}
	}
	const realIp = request.headers.get('x-real-ip')?.trim();
	return `${scope}:${realIp || 'unknown'}`;
}

function tooManyBearerFailuresResponse(): Response {
	return json(
		{
			error: 'Too Many Requests',
			message: 'Too many failed API authentication attempts. Please wait 15 minutes.'
		},
		{ status: 429, headers: { 'Cache-Control': 'no-store' } }
	);
}

export const DEFAULT_DEV_API_KEY = 'omnix_sk_dev_default_token_256bit_0123456789abcdef';
export const MAX_ROTATION_GRACE_SECONDS = 3600;

export type StorefrontApiKeySource = 'database' | 'env' | 'default_dev';
export type PulseApiKeySource = 'database' | 'env' | 'none';

export interface RotateStorefrontKeyOptions {
	graceSeconds?: number;
	platformEnv?: Record<string, unknown>;
}

export interface VerifyBearerTokenOptions {
	allowGraceKey?: boolean;
}

let envFilesLoaded = false;

function loadLocalEnvFiles(): void {
	if (envFilesLoaded) return;
	envFilesLoaded = true;
	try {
		if (typeof process.loadEnvFile === 'function') {
			try { process.loadEnvFile('.env'); } catch {}
			try { process.loadEnvFile('.env.local'); } catch {}
		}
	} catch {}
}

loadLocalEnvFiles();

interface StoredApiKeys {
	storefrontApiKey?: string;
	storefrontApiKeyRotatedAt?: string;
	storefrontApiKeyPrevious?: string;
	storefrontApiKeyGraceUntil?: string;
	pulseApiKey?: string;
}

function readStoredKeysFromDb(): StoredApiKeys {
	try {
		const db = getDb();
		const row = db
			.select({
				storefrontApiKeyEncrypted: storefrontConfig.storefrontApiKeyEncrypted,
				storefrontApiKeyRotatedAt: storefrontConfig.storefrontApiKeyRotatedAt,
				storefrontApiKeyPreviousEncrypted: storefrontConfig.storefrontApiKeyPreviousEncrypted,
				storefrontApiKeyGraceUntil: storefrontConfig.storefrontApiKeyGraceUntil,
				pulseApiKeyEncrypted: storefrontConfig.pulseApiKeyEncrypted
			})
			.from(storefrontConfig)
			.where(eq(storefrontConfig.id, 1))
			.get();
		if (!row) return {};
		const storefrontApiKey = decryptPayload(row.storefrontApiKeyEncrypted)?.trim() || undefined;
		const pulseApiKey = decryptPayload(row.pulseApiKeyEncrypted)?.trim() || undefined;
		const graceUntil = row.storefrontApiKeyGraceUntil?.trim() || undefined;
		const hasStoredPrevious = Boolean(row.storefrontApiKeyPreviousEncrypted || graceUntil);
		const graceMs = graceUntil ? Date.parse(graceUntil) : Number.NaN;
		const graceActive = Boolean(graceUntil && Number.isFinite(graceMs) && graceMs > Date.now());

		if (hasStoredPrevious && !graceActive) {
			try {
				db.update(storefrontConfig)
					.set({
						storefrontApiKeyPreviousEncrypted: null,
						storefrontApiKeyGraceUntil: null
					})
					.where(eq(storefrontConfig.id, 1))
					.run();
			} catch {
				// Non-fatal: expired key is still ignored below
			}
			return {
				storefrontApiKey,
				storefrontApiKeyRotatedAt: row.storefrontApiKeyRotatedAt?.trim() || undefined,
				storefrontApiKeyPrevious: undefined,
				storefrontApiKeyGraceUntil: undefined,
				pulseApiKey
			};
		}

		const storefrontApiKeyPrevious =
			decryptPayload(row.storefrontApiKeyPreviousEncrypted)?.trim() || undefined;
		return {
			storefrontApiKey,
			storefrontApiKeyRotatedAt: row.storefrontApiKeyRotatedAt?.trim() || undefined,
			storefrontApiKeyPrevious,
			storefrontApiKeyGraceUntil: graceUntil,
			pulseApiKey
		};
	} catch {
		return {};
	}
}

function isGraceWindowActive(dbKeys: StoredApiKeys, nowMs = Date.now()): boolean {
	if (!dbKeys.storefrontApiKey || !dbKeys.storefrontApiKeyPrevious || !dbKeys.storefrontApiKeyGraceUntil) {
		return false;
	}
	const graceMs = Date.parse(dbKeys.storefrontApiKeyGraceUntil);
	return Number.isFinite(graceMs) && graceMs > nowMs;
}

export function getConfiguredApiKey(platformEnv?: Record<string, unknown>): string {
	loadLocalEnvFiles();
	const dbKeys = readStoredKeysFromDb();
	if (dbKeys.storefrontApiKey) {
		return dbKeys.storefrontApiKey;
	}
	const envKey =
		(platformEnv?.OMNIX_API_KEY as string | undefined) ||
		process.env.OMNIX_API_KEY ||
		DEFAULT_DEV_API_KEY;
	return envKey.trim();
}

export function getConfiguredPulseApiKey(platformEnv?: Record<string, unknown>): string | undefined {
	loadLocalEnvFiles();
	const dbKeys = readStoredKeysFromDb();
	if (dbKeys.pulseApiKey) {
		return dbKeys.pulseApiKey;
	}
	const key =
		(platformEnv?.PULSE_API_KEY as string | undefined) ||
		process.env.PULSE_API_KEY;
	return key?.trim() || undefined;
}

export function getApiKeySources(platformEnv?: Record<string, unknown>): {
	storefrontKeySource: StorefrontApiKeySource;
	pulseKeySource: PulseApiKeySource;
	storefrontKeyRotatedAt: string | null;
	storefrontKeyGraceUntil: string | null;
} {
	loadLocalEnvFiles();
	const dbKeys = readStoredKeysFromDb();

	const envAdminKey = ((platformEnv?.OMNIX_API_KEY as string | undefined) || process.env.OMNIX_API_KEY)?.trim();
	const storefrontKeySource: StorefrontApiKeySource = dbKeys.storefrontApiKey
		? 'database'
		: envAdminKey
			? 'env'
			: 'default_dev';

	const envPulseKey = ((platformEnv?.PULSE_API_KEY as string | undefined) || process.env.PULSE_API_KEY)?.trim();
	const pulseKeySource: PulseApiKeySource = dbKeys.pulseApiKey
		? 'database'
		: envPulseKey
			? 'env'
			: 'none';

	return {
		storefrontKeySource,
		pulseKeySource,
		storefrontKeyRotatedAt: dbKeys.storefrontApiKey ? (dbKeys.storefrontApiKeyRotatedAt ?? null) : null,
		storefrontKeyGraceUntil: isGraceWindowActive(dbKeys) ? (dbKeys.storefrontApiKeyGraceUntil ?? null) : null
	};
}

export function generateStorefrontApiKey(): string {
	return `omnix_sk_${randomBytes(32).toString('hex')}`;
}

export function generatePulseApiKey(): string {
	return `omnix_pk_${randomBytes(32).toString('hex')}`;
}

function persistEncryptedApiKey(
	column: 'storefrontApiKeyEncrypted' | 'pulseApiKeyEncrypted',
	nextKey: string
): string {
	const db = getDb();
	ensureDefaultStorefrontConfig(db);
	const encrypted = encryptPayload(nextKey);
	const now = new Date().toISOString();
	db.update(storefrontConfig)
		.set({
			[column]: encrypted,
			updatedAt: now
		})
		.where(eq(storefrontConfig.id, 1))
		.run();
	return nextKey;
}

export function rotateStorefrontApiKey(
	customKey?: string,
	options?: RotateStorefrontKeyOptions
): string {
	const db = getDb();
	ensureDefaultStorefrontConfig(db);

	const nextKey = customKey?.trim() || generateStorefrontApiKey();
	const now = new Date();
	const nowIso = now.toISOString();

	const rawGrace = options?.graceSeconds ?? 0;
	const graceSeconds =
		Number.isFinite(rawGrace) && rawGrace > 0
			? Math.min(Math.floor(rawGrace), MAX_ROTATION_GRACE_SECONDS)
			: 0;

	let previousEncrypted: string | null = null;
	let graceUntilIso: string | null = null;

	if (graceSeconds > 0) {
		const previousKey = getConfiguredApiKey(options?.platformEnv);
		const isProd = process.env.NODE_ENV === 'production';
		if (
			previousKey &&
			previousKey !== nextKey &&
			!(isProd && previousKey === DEFAULT_DEV_API_KEY)
		) {
			previousEncrypted = encryptPayload(previousKey);
			graceUntilIso = new Date(now.getTime() + graceSeconds * 1000).toISOString();
		}
	}

	db.update(storefrontConfig)
		.set({
			storefrontApiKeyEncrypted: encryptPayload(nextKey),
			storefrontApiKeyRotatedAt: nowIso,
			storefrontApiKeyPreviousEncrypted: previousEncrypted,
			storefrontApiKeyGraceUntil: graceUntilIso,
			updatedAt: nowIso
		})
		.where(eq(storefrontConfig.id, 1))
		.run();

	return nextKey;
}

export function rotatePulseApiKey(customKey?: string): string {
	const nextKey = customKey?.trim() || generatePulseApiKey();
	return persistEncryptedApiKey('pulseApiKeyEncrypted', nextKey);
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
	clientIp?: string,
	options?: VerifyBearerTokenOptions
): { valid: boolean; errorResponse?: Response } {
	const rateKey = getBearerClientKey(request, 'bearer', clientIp);
	if (!failedBearerLimiter.peek(rateKey, BEARER_FAIL_MAX_ATTEMPTS, BEARER_FAIL_WINDOW_MS)) {
		return { valid: false, errorResponse: tooManyBearerFailuresResponse() };
	}

	const authHeader = request.headers.get('authorization') || request.headers.get('Authorization');
	if (!authHeader || !authHeader.startsWith('Bearer ')) {
		if (!failedBearerLimiter.check(rateKey, BEARER_FAIL_MAX_ATTEMPTS, BEARER_FAIL_WINDOW_MS)) {
			return { valid: false, errorResponse: tooManyBearerFailuresResponse() };
		}
		return {
			valid: false,
			errorResponse: json(
				{ error: 'Unauthorized', message: 'Missing or malformed Authorization: Bearer <token> header' },
				{ status: 401 }
			)
		};
	}

	const providedToken = authHeader.slice('Bearer '.length).trim();
	loadLocalEnvFiles();
	const dbKeys = readStoredKeysFromDb();
	const expectedToken = (
		dbKeys.storefrontApiKey ||
		(platformEnv?.OMNIX_API_KEY as string | undefined) ||
		process.env.OMNIX_API_KEY ||
		DEFAULT_DEV_API_KEY
	).trim();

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
		failedBearerLimiter.reset(rateKey);
		return { valid: true };
	}

	const allowGraceKey = options?.allowGraceKey ?? true;
	if (
		allowGraceKey &&
		isGraceWindowActive(dbKeys) &&
		dbKeys.storefrontApiKeyPrevious &&
		safeCompareTokens(providedToken, dbKeys.storefrontApiKeyPrevious)
	) {
		failedBearerLimiter.reset(rateKey);
		return { valid: true };
	}

	if (!failedBearerLimiter.check(rateKey, BEARER_FAIL_MAX_ATTEMPTS, BEARER_FAIL_WINDOW_MS)) {
		return { valid: false, errorResponse: tooManyBearerFailuresResponse() };
	}

	return {
		valid: false,
		errorResponse: json(
			{ error: 'Unauthorized', message: 'Invalid Bearer API token' },
			{ status: 401 }
		)
	};
}

export function verifyPulseBearerToken(
	request: Request,
	platformEnv?: Record<string, unknown>,
	clientIp?: string
): { valid: boolean; errorResponse?: Response } {
	const rateKey = getBearerClientKey(request, 'pulse_bearer', clientIp);
	if (!failedBearerLimiter.peek(rateKey, BEARER_FAIL_MAX_ATTEMPTS, BEARER_FAIL_WINDOW_MS)) {
		return { valid: false, errorResponse: tooManyBearerFailuresResponse() };
	}

	const authHeader = request.headers.get('authorization') || request.headers.get('Authorization');
	if (!authHeader || !authHeader.startsWith('Bearer ')) {
		if (!failedBearerLimiter.check(rateKey, BEARER_FAIL_MAX_ATTEMPTS, BEARER_FAIL_WINDOW_MS)) {
			return { valid: false, errorResponse: tooManyBearerFailuresResponse() };
		}
		return {
			valid: false,
			errorResponse: json(
				{ error: 'Unauthorized', message: 'Missing or malformed Authorization: Bearer <token> header' },
				{ status: 401 }
			)
		};
	}

	const providedToken = authHeader.slice('Bearer '.length).trim();
	const expectedPulseToken = getConfiguredPulseApiKey(platformEnv);

	if (!expectedPulseToken) {
		return {
			valid: false,
			errorResponse: json(
				{
					error: 'Service Unavailable',
					message: 'Omnix Pulse API key is not provisioned yet. Open BackOffice Settings -> Connectivity to generate one.'
				},
				{ status: 503 }
			)
		};
	}

	if (safeCompareTokens(providedToken, expectedPulseToken)) {
		failedBearerLimiter.reset(rateKey);
		return { valid: true };
	}

	if (!failedBearerLimiter.check(rateKey, BEARER_FAIL_MAX_ATTEMPTS, BEARER_FAIL_WINDOW_MS)) {
		return { valid: false, errorResponse: tooManyBearerFailuresResponse() };
	}

	return {
		valid: false,
		errorResponse: json(
			{ error: 'Unauthorized', message: 'Invalid Omnix Pulse API token' },
			{ status: 401 }
		)
	};
}
