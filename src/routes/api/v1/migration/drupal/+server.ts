// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { RequestHandler } from './$types';
import { handleOcfMigrationPost } from '$lib/server/migration/ocfMigration';

// Backward-compatible legacy alias; delegates to canonical OCF migration handler.
export const POST: RequestHandler = async ({ request, platform }) => {
	return handleOcfMigrationPost(request, platform?.env as Record<string, unknown> | undefined);
};
