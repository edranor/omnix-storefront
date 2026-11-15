import type { RequestHandler } from './$types';
import { handleOcfMigrationPost } from '$lib/server/migration/ocfMigration';

// Backward-compatible legacy alias; delegates to canonical OCF migration handler.
export const POST: RequestHandler = async ({ request, platform }) => {
	return handleOcfMigrationPost(request, platform?.env as Record<string, unknown> | undefined);
};
