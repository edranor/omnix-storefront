// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createHash, randomBytes, randomInt, scrypt, scryptSync, timingSafeEqual } from 'node:crypto';
import { and, eq, isNull, lte, ne, or } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import {
	customers,
	customerSessions,
	emailVerificationCodes,
	listings,
	orderItems,
	orders,
	type CustomerRow
} from '$lib/server/db/schema';
import { createUlid } from '$lib/server/utils/ulid';
import { SlidingWindowRateLimiter } from '$lib/server/utils/rateLimiter';

export const SESSION_COOKIE_NAME = 'omnix_session';
export const SESSION_DURATION_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
export const VERIFICATION_CODE_TTL_MS = 15 * 60 * 1000; // 15 minutes
export const MAX_CODE_ATTEMPTS = 5;
export const MAX_PASSWORD_LENGTH = 128;

const DUMMY_SALT = '0123456789abcdef0123456789abcdef';
const DUMMY_HASH_BUF = scryptSync('dummy_password_for_constant_time', DUMMY_SALT, 64, {
	N: 16384,
	r: 8,
	p: 1
});

export interface SafeCustomer {
	id: string;
	email: string;
	name: string;
	phone: string | null;
	emailVerified: boolean;
	status: 'ACTIVE' | 'BLOCKED';
	invoiceRequested: boolean;
	invoiceRequestedAt: string | null;
	invoiceApproved: boolean;
	createdAt: string;
	updatedAt: string;
}

export function toSafeCustomer(row: CustomerRow): SafeCustomer {
	return {
		id: row.id,
		email: row.email,
		name: row.name,
		phone: row.phone ?? null,
		emailVerified: Boolean(row.emailVerified),
		status: row.status === 'BLOCKED' ? 'BLOCKED' : 'ACTIVE',
		invoiceRequested: Boolean(row.invoiceRequested),
		invoiceRequestedAt: row.invoiceRequestedAt ?? null,
		invoiceApproved: Boolean(row.invoiceApproved),
		createdAt: row.createdAt,
		updatedAt: row.updatedAt
	};
}

export function sha256Hex(input: string): string {
	return createHash('sha256').update(input, 'utf8').digest('hex');
}

function scryptAsync(password: string, salt: string): Promise<Buffer> {
	return new Promise((resolve, reject) => {
		scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, derivedKey) => {
			if (err) reject(err);
			else resolve(derivedKey);
		});
	});
}

export function hashPassword(password: string): string {
	if (typeof password !== 'string' || password.length > MAX_PASSWORD_LENGTH) {
		throw new Error(`Password must not exceed ${MAX_PASSWORD_LENGTH} characters.`);
	}
	const salt = randomBytes(16).toString('hex');
	const derived = scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
	return `scrypt:${salt}:${derived.toString('hex')}`;
}

export async function hashPasswordAsync(password: string): Promise<string> {
	if (typeof password !== 'string' || password.length > MAX_PASSWORD_LENGTH) {
		throw new Error(`Password must not exceed ${MAX_PASSWORD_LENGTH} characters.`);
	}
	const salt = randomBytes(16).toString('hex');
	const derived = await scryptAsync(password, salt);
	return `scrypt:${salt}:${derived.toString('hex')}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
	try {
		if (typeof password !== 'string' || password.length > MAX_PASSWORD_LENGTH) {
			return false;
		}
		const parts = storedHash.split(':');
		if (parts.length !== 3 || parts[0] !== 'scrypt') {
			return false;
		}
		const salt = parts[1];
		const expectedBuf = Buffer.from(parts[2], 'hex');
		const derivedBuf = scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
		if (expectedBuf.length !== derivedBuf.length) return false;
		return timingSafeEqual(expectedBuf, derivedBuf);
	} catch {
		return false;
	}
}

export async function verifyPasswordAsync(password: string, storedHash: string): Promise<boolean> {
	try {
		if (typeof password !== 'string' || password.length > MAX_PASSWORD_LENGTH) {
			return false;
		}
		const parts = storedHash.split(':');
		if (parts.length !== 3 || parts[0] !== 'scrypt') {
			return false;
		}
		const salt = parts[1];
		const expectedBuf = Buffer.from(parts[2], 'hex');
		const derivedBuf = await scryptAsync(password, salt);
		if (expectedBuf.length !== derivedBuf.length) return false;
		return timingSafeEqual(expectedBuf, derivedBuf);
	} catch {
		return false;
	}
}

export function performDummyPasswordCheck(password: string): void {
	try {
		const bounded = typeof password === 'string' ? password.slice(0, MAX_PASSWORD_LENGTH) : '';
		const derivedBuf = scryptSync(bounded, DUMMY_SALT, 64, { N: 16384, r: 8, p: 1 });
		timingSafeEqual(DUMMY_HASH_BUF, derivedBuf);
	} catch {
		// Ignore
	}
}

export async function performDummyPasswordCheckAsync(password: string): Promise<void> {
	try {
		const bounded = typeof password === 'string' ? password.slice(0, MAX_PASSWORD_LENGTH) : '';
		const derivedBuf = await scryptAsync(bounded, DUMMY_SALT);
		timingSafeEqual(DUMMY_HASH_BUF, derivedBuf);
	} catch {
		// Ignore
	}
}

// Rate limiter for auth endpoints
const authRateLimiter = new SlidingWindowRateLimiter({ pruneThreshold: 2000 });

export function checkAuthRateLimit(
	key: string,
	maxAttempts = 8,
	windowMs = 15 * 60 * 1000
): boolean {
	return authRateLimiter.check(key, maxAttempts, windowMs);
}

export function resetAuthRateLimit(key: string): void {
	authRateLimiter.reset(key);
}

export function clearAuthRateLimits(): void {
	authRateLimiter.clear();
}

export function createCustomerSession(customerId: string): {
	token: string;
	expiresAt: Date;
} {
	const db = getDb();
	const token = randomBytes(32).toString('base64url');
	const tokenHash = sha256Hex(token);
	const now = new Date();
	const expiresAt = new Date(now.getTime() + SESSION_DURATION_MS);

	db.insert(customerSessions)
		.values({
			id: `ses_${createUlid()}`,
			customerId,
			tokenHash,
			expiresAt: expiresAt.toISOString(),
			createdAt: now.toISOString()
		})
		.run();

	return { token, expiresAt };
}

export function getCustomerFromSessionToken(token: string | undefined | null): SafeCustomer | null {
	if (!token || !token.trim()) return null;
	const db = getDb();
	const tokenHash = sha256Hex(token.trim());
	const session = db
		.select()
		.from(customerSessions)
		.where(eq(customerSessions.tokenHash, tokenHash))
		.get();

	if (!session) return null;

	const nowIso = new Date().toISOString();
	if (session.expiresAt <= nowIso) {
		db.delete(customerSessions).where(eq(customerSessions.id, session.id)).run();
		return null;
	}

	const customer = db
		.select()
		.from(customers)
		.where(eq(customers.id, session.customerId))
		.get();

	if (!customer || customer.status === 'BLOCKED') {
		db.delete(customerSessions).where(eq(customerSessions.id, session.id)).run();
		return null;
	}

	return toSafeCustomer(customer);
}

export function revokeCustomerSession(token: string | undefined | null): void {
	if (!token || !token.trim()) return;
	const db = getDb();
	const tokenHash = sha256Hex(token.trim());
	db.delete(customerSessions).where(eq(customerSessions.tokenHash, tokenHash)).run();
}

export function revokeAllCustomerSessions(customerId: string): void {
	if (!customerId || !customerId.trim()) return;
	const db = getDb();
	db.delete(customerSessions).where(eq(customerSessions.customerId, customerId.trim())).run();
}

export function issueEmailVerificationCode(
	customerId: string,
	email: string,
	purpose: 'VERIFY_EMAIL' | 'RESET_PASSWORD' = 'VERIFY_EMAIL'
): string {
	const db = getDb();
	const now = new Date();
	const expiresAt = new Date(now.getTime() + VERIFICATION_CODE_TTL_MS);

	// Invalidate any previous unused codes for this customer & purpose
	db.update(emailVerificationCodes)
		.set({ usedAt: now.toISOString() })
		.where(
			and(
				eq(emailVerificationCodes.customerId, customerId),
				eq(emailVerificationCodes.purpose, purpose),
				isNull(emailVerificationCodes.usedAt)
			)
		)
		.run();

	const code = randomInt(100000, 1000000).toString();
	const codeHash = sha256Hex(code);

	db.insert(emailVerificationCodes)
		.values({
			id: `evc_${createUlid()}`,
			customerId,
			email: email.trim().toLowerCase(),
			purpose,
			codeHash,
			attempts: 0,
			expiresAt: expiresAt.toISOString(),
			usedAt: null,
			createdAt: now.toISOString()
		})
		.run();

	return code;
}

export function verifyEmailCode(
	email: string,
	code: string,
	purpose: 'VERIFY_EMAIL' | 'RESET_PASSWORD' = 'VERIFY_EMAIL'
): { valid: boolean; customerId?: string; reason?: string } {
	const cleanEmail = email.trim().toLowerCase();
	const cleanCode = code.trim();
	if (!/^\d{6}$/.test(cleanCode)) {
		return { valid: false, reason: 'Verification code must be 6 digits.' };
	}

	const db = getDb();
	const activeRecords = db
		.select()
		.from(emailVerificationCodes)
		.where(
			and(
				eq(emailVerificationCodes.email, cleanEmail),
				eq(emailVerificationCodes.purpose, purpose),
				isNull(emailVerificationCodes.usedAt)
			)
		)
		.all();

	if (activeRecords.length === 0) {
		return { valid: false, reason: 'No active verification code found. Please request a new code.' };
	}

	// Pick most recent active record
	const record = activeRecords.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
	const nowIso = new Date().toISOString();

	if (record.expiresAt <= nowIso) {
		db.update(emailVerificationCodes)
			.set({ usedAt: 'EXPIRED' })
			.where(eq(emailVerificationCodes.id, record.id))
			.run();
		return { valid: false, reason: 'Verification code has expired. Please request a new code.' };
	}

	if (record.attempts >= MAX_CODE_ATTEMPTS) {
		db.update(emailVerificationCodes)
			.set({ usedAt: 'LOCKED_OUT' })
			.where(eq(emailVerificationCodes.id, record.id))
			.run();
		return {
			valid: false,
			reason: 'Too many incorrect attempts. This code has been invalidated; please request a new code.'
		};
	}

	const candidateHashBuf = Buffer.from(sha256Hex(cleanCode), 'hex');
	const expectedHashBuf = Buffer.from(record.codeHash, 'hex');

	const isMatch =
		candidateHashBuf.length === expectedHashBuf.length &&
		timingSafeEqual(candidateHashBuf, expectedHashBuf);

	if (!isMatch) {
		const nextAttempts = record.attempts + 1;
		db.update(emailVerificationCodes)
			.set({
				attempts: nextAttempts,
				usedAt: nextAttempts >= MAX_CODE_ATTEMPTS ? 'LOCKED_OUT' : null
			})
			.where(eq(emailVerificationCodes.id, record.id))
			.run();

		if (nextAttempts >= MAX_CODE_ATTEMPTS) {
			return {
				valid: false,
				reason: 'Too many incorrect attempts. This code has been invalidated; please request a new code.'
			};
		}
		return {
			valid: false,
			reason: `Invalid verification code (${MAX_CODE_ATTEMPTS - nextAttempts} attempt(s) remaining).`
		};
	}

	db.update(emailVerificationCodes)
		.set({ usedAt: nowIso })
		.where(eq(emailVerificationCodes.id, record.id))
		.run();

	if (purpose === 'VERIFY_EMAIL') {
		db.update(customers)
			.set({
				emailVerified: true,
				updatedAt: nowIso
			})
			.where(eq(customers.id, record.customerId))
			.run();
	}

	return { valid: true, customerId: record.customerId };
}

export function releaseListingIfNoOtherActiveOrder(
	dbOrTx: Pick<ReturnType<typeof getDb>, 'select' | 'update'>,
	inventoryItemId: string,
	excludingOrderId: string,
	nowIso: string
): void {
	const otherActiveHold = dbOrTx
		.select({ orderId: orders.id })
		.from(orderItems)
		.innerJoin(orders, eq(orderItems.orderId, orders.id))
		.where(
			and(
				eq(orderItems.inventoryItemId, inventoryItemId),
				ne(orders.id, excludingOrderId),
				or(
					eq(orders.status, 'CHECKOUT_LOCK'),
					eq(orders.status, 'AWAITING_PAYMENT'),
					eq(orders.status, 'PAID'),
					eq(orders.status, 'DISPATCHED')
				)
			)
		)
		.get();

	if (!otherActiveHold) {
		dbOrTx
			.update(listings)
			.set({ status: 'ACTIVE', updatedAt: nowIso })
			.where(
				and(
					eq(listings.inventoryItemId, inventoryItemId),
					eq(listings.status, 'RESERVED')
				)
			)
			.run();
	}
}

/**
 * Automatically expires any CHECKOUT_LOCK or AWAITING_PAYMENT orders whose expiresAt timestamp has passed,
 * releasing their reserved listings back to ACTIVE and tracking customer lock abandonments.
 */
export function expireStaleCheckoutLocks(): number {
	const db = getDb();
	const nowIso = new Date().toISOString();

	const expiredOrders = db
		.select()
		.from(orders)
		.where(
			and(
				or(eq(orders.status, 'CHECKOUT_LOCK'), eq(orders.status, 'AWAITING_PAYMENT')),
				lte(orders.expiresAt, nowIso)
			)
		)
		.all();

	let expiredCount = 0;
	for (const ord of expiredOrders) {
		const cancelled = db.transaction((tx) => {
			const updated = tx
				.update(orders)
				.set({ status: 'CANCELLED', updatedAt: nowIso })
				.where(and(eq(orders.id, ord.id), eq(orders.status, ord.status)))
				.run();
			if (updated.changes === 0) {
				return false;
			}

			const items = tx
				.select()
				.from(orderItems)
				.where(eq(orderItems.orderId, ord.id))
				.all();

			for (const item of items) {
				releaseListingIfNoOtherActiveOrder(tx, item.inventoryItemId, ord.id, nowIso);
			}

			if (ord.status === 'CHECKOUT_LOCK') {
				const cust = tx
					.select()
					.from(customers)
					.where(eq(customers.id, ord.customerId))
					.get();
				if (cust) {
					tx.update(customers)
						.set({
							abandonedLocksCount: (cust.abandonedLocksCount || 0) + 1,
							lastAbandonedLockAt: nowIso,
							updatedAt: nowIso
						})
						.where(eq(customers.id, cust.id))
						.run();
				}
			}

			return true;
		});

		if (cancelled) {
			expiredCount++;
		}
	}

	return expiredCount;
}
