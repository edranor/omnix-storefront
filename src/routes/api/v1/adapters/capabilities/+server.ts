// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { json, type RequestHandler } from '@sveltejs/kit';
import { AdapterRegistry } from '$lib/server/adapters/AdapterRegistry';
import { verifyBearerToken } from '$lib/server/auth/apiAuth';

export const GET: RequestHandler = async ({ request, platform }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	const adapters = await AdapterRegistry.getAllCapabilities();
	return json(adapters);
};
