// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { RequestHandler } from './$types';
import { getPublicStorefrontUrl } from '$lib/server/url';

export const GET: RequestHandler = async ({ request }) => {
	const baseUrl = getPublicStorefrontUrl(request);
	const body = [
		'User-agent: *',
		'Allow: /',
		'Disallow: /api/',
		'Disallow: /account',
		'Disallow: /basket',
		'Disallow: /checkout',
		'Disallow: /login',
		'',
		`Sitemap: ${baseUrl}/sitemap.xml`,
		''
	].join('\n');

	return new Response(body, {
		status: 200,
		headers: {
			'Content-Type': 'text/plain; charset=utf-8',
			'Cache-Control': 'public, max-age=3600'
		}
	});
};
