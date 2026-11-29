// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { RequestHandler } from '@sveltejs/kit';
import { verifyPulseBearerToken } from '$lib/server/auth/apiAuth';
import { createHealthTelemetryResponse } from '$lib/server/healthResponse';

export const GET: RequestHandler = async ({ request, platform, url }) => {
	const auth = verifyPulseBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	return createHealthTelemetryResponse(url);
};
