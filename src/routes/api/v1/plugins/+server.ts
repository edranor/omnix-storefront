// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { json, type RequestHandler } from '@sveltejs/kit';
import { verifyBearerToken } from '$lib/server/auth/apiAuth';
import { getDb } from '$lib/server/db';
import { pluginRegistry } from '$lib/server/plugins/PluginRegistry';

export const GET: RequestHandler = async ({ request, platform }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	const db = getDb();
	const plugins = pluginRegistry.getAllPlugins(db);

	return json({
		plugins
	});
};

export const PUT: RequestHandler = async ({ request, platform }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	let body: {
		pluginId?: string;
		isEnabled?: boolean;
		isDefault?: boolean;
		config?: unknown;
	};
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Bad Request', message: 'Invalid JSON body.' }, { status: 400 });
	}

	const pluginId = (body.pluginId || '').trim();
	if (!pluginId) {
		return json({ error: 'Bad Request', message: 'pluginId is required.' }, { status: 400 });
	}

	const db = getDb();
	const result = pluginRegistry.updatePlugin(db, pluginId, {
		isEnabled: body.isEnabled,
		isDefault: body.isDefault,
		config: body.config
	});

	if (!result.success) {
		return json(
			{
				error: 'Bad Request',
				message: result.errors?.join('; ') || 'Invalid plugin update.'
			},
			{ status: 400 }
		);
	}

	return json({
		success: true,
		plugin: result.plugin
	});
};
