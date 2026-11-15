import type { RequestHandler } from './$types';
import { handleOcfMigrationPost } from '$lib/server/migration/ocfMigration';

export const POST: RequestHandler = async ({ request, platform }) => {
	return handleOcfMigrationPost(request, platform?.env as Record<string, unknown> | undefined);
};
