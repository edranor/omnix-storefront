// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { json, type RequestHandler } from '@sveltejs/kit';
import { verifyBearerToken } from '$lib/server/auth/apiAuth';
import { getDb } from '$lib/server/db';
import { saveBackofficeHeartbeat } from '$lib/server/metrics';

function toNonNegativeInt(value: unknown, fallback = 0): number {
	const parsed = Number(value);
	if (!Number.isFinite(parsed)) return fallback;
	return Math.max(0, Math.trunc(parsed));
}

function toValidIsoOrNull(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	const trimmed = value.trim();
	if (!trimmed) return null;
	const ms = Date.parse(trimmed);
	return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function toStatusStringOrNull(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	const trimmed = value.trim();
	return trimmed ? trimmed.slice(0, 64) : null;
}

export const POST: RequestHandler = async ({ request, platform }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	let body: Record<string, unknown>;
	try {
		body = (await request.json()) as Record<string, unknown>;
	} catch {
		return json({ error: 'Bad Request', message: 'Invalid JSON body' }, { status: 400 });
	}

	if (!body || typeof body !== 'object' || Array.isArray(body)) {
		return json({ error: 'Bad Request', message: 'Expected a JSON object heartbeat payload' }, { status: 400 });
	}

	const rawPoll = Number(body.pollIntervalSeconds ?? 15);
	const pollIntervalSeconds = Number.isFinite(rawPoll)
		? Math.min(3600, Math.max(5, Math.round(rawPoll)))
		: 15;

	const saved = saveBackofficeHeartbeat(getDb(), {
		pollIntervalSeconds,
		daemonActive: body.daemonActive === undefined ? true : Boolean(body.daemonActive),
		syncStatus: body.syncStatus === 'error' ? 'error' : 'ok',
		lastSummary: typeof body.lastSummary === 'string' && body.lastSummary.trim() ? body.lastSummary.trim().slice(0, 500) : null,
		lastError: typeof body.lastError === 'string' && body.lastError.trim() ? body.lastError.trim().slice(0, 500) : null,
		cmsDirty: Boolean(body.cmsDirty),
		activeListings: toNonNegativeInt(body.activeListings),
		reservedListings: toNonNegativeInt(body.reservedListings),
		soldListings: toNonNegativeInt(body.soldListings),
		customersCount: toNonNegativeInt(body.customersCount),
		ordersCount: toNonNegativeInt(body.ordersCount),
		lastBackupAt: toValidIsoOrNull(body.lastBackupAt),
		localBackupStatus: toStatusStringOrNull(body.localBackupStatus),
		offPcBackupStatus: toStatusStringOrNull(body.offPcBackupStatus),
		lastOffPcBackupAt: toValidIsoOrNull(body.lastOffPcBackupAt),
		backupEncrypted: typeof body.backupEncrypted === 'boolean' ? body.backupEncrypted : null
	});

	return json({
		status: 'ok',
		lastSyncedAt: saved.lastSyncedAt
	});
};
