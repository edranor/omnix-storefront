// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { json, type RequestHandler } from '@sveltejs/kit';
import { and, asc, gt, isNull } from 'drizzle-orm';
import { verifyBearerToken } from '$lib/server/auth/apiAuth';
import { getDb } from '$lib/server/db';
import { syncEvents } from '$lib/server/db/schema';

export const GET: RequestHandler = async ({ request, platform, url }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	const since = url.searchParams.get('since') || '';
	const limitParam = Number(url.searchParams.get('limit') || '100');
	const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 500) : 100;

	const db = getDb();
	const condition = since
		? and(isNull(syncEvents.acknowledgedAt), gt(syncEvents.eventId, since))
		: isNull(syncEvents.acknowledgedAt);

	const rows = db
		.select()
		.from(syncEvents)
		.where(condition)
		.orderBy(asc(syncEvents.eventId))
		.limit(limit + 1)
		.all();

	const hasMore = rows.length > limit;
	const slice = hasMore ? rows.slice(0, limit) : rows;

	const events = slice.map((r) => {
		const parsed = JSON.parse(r.payloadJson || '{}');
		const inquiryDetails =
			parsed.inquiryDetails || (parsed.orderNumber || parsed.senderName ? parsed : undefined);
		return {
			eventId: r.eventId,
			timestamp: r.timestamp,
			type: r.type,
			inventoryItemId: r.inventoryItemId,
			channel: r.channel,
			...(r.externalListingId ? { externalListingId: r.externalListingId } : {}),
			...(parsed.saleDetails ? { saleDetails: parsed.saleDetails } : {}),
			...(inquiryDetails ? { inquiryDetails } : {}),
			...(parsed.errorDetails ? { errorDetails: parsed.errorDetails } : {})
		};
	});

	const cursor = events.length > 0 ? events[events.length - 1].eventId : since || null;

	return json({
		cursor,
		hasMore,
		events
	});
};
