import { json, type RequestHandler } from '@sveltejs/kit';
import { and, inArray, isNull, lte } from 'drizzle-orm';
import { verifyBearerToken } from '$lib/server/auth/apiAuth';
import { getDb } from '$lib/server/db';
import { syncEvents } from '$lib/server/db/schema';

export const POST: RequestHandler = async ({ request, platform }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	let body: { cursor?: string; eventIds?: string[] };
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Bad Request', message: 'Invalid JSON body' }, { status: 400 });
	}

	const db = getDb();
	const now = new Date().toISOString();

	if (typeof body.cursor === 'string' && body.cursor.trim()) {
		const cursor = body.cursor.trim();
		const res = db
			.update(syncEvents)
			.set({ acknowledgedAt: now })
			.where(and(isNull(syncEvents.acknowledgedAt), lte(syncEvents.eventId, cursor)))
			.run();

		return json({
			acknowledgedCursor: cursor,
			acknowledgedCount: res.changes,
			acknowledgedAt: now
		});
	}

	if (Array.isArray(body.eventIds) && body.eventIds.length > 0) {
		const res = db
			.update(syncEvents)
			.set({ acknowledgedAt: now })
			.where(and(isNull(syncEvents.acknowledgedAt), inArray(syncEvents.eventId, body.eventIds)))
			.run();

		return json({
			acknowledgedCursor: body.eventIds[body.eventIds.length - 1],
			acknowledgedCount: res.changes,
			acknowledgedAt: now
		});
	}

	return json(
		{ error: 'Bad Request', message: 'Expected {"cursor": "evt_..."} or {"eventIds": [...]}' },
		{ status: 400 }
	);
};
