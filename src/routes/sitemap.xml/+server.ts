// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { RequestHandler } from './$types';
import { desc, eq } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { listings } from '$lib/server/db/schema';
import { getPublicStorefrontUrl } from '$lib/server/url';

function escapeXml(raw: string): string {
	return raw
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&apos;');
}

function formatLastMod(iso: string | null | undefined): string | null {
	if (!iso) return null;
	const parsed = new Date(iso);
	if (Number.isNaN(parsed.getTime())) return null;
	return parsed.toISOString().slice(0, 10);
}

export const GET: RequestHandler = async ({ request }) => {
	const baseUrl = getPublicStorefrontUrl(request);
	const db = getDb();

	const activeListings = db
		.select({
			id: listings.id,
			slug: listings.slug,
			updatedAt: listings.updatedAt
		})
		.from(listings)
		.where(eq(listings.status, 'ACTIVE'))
		.orderBy(desc(listings.updatedAt))
		.all();

	const staticRoutes: Array<{ path: string; changefreq: string; priority: string }> = [
		{ path: '/', changefreq: 'daily', priority: '1.0' },
		{ path: '/about', changefreq: 'monthly', priority: '0.5' },
		{ path: '/terms', changefreq: 'monthly', priority: '0.4' },
		{ path: '/privacy', changefreq: 'monthly', priority: '0.4' },
		{ path: '/contact', changefreq: 'monthly', priority: '0.5' }
	];

	const urls: string[] = [];

	for (const route of staticRoutes) {
		const loc = `${baseUrl}${route.path}`;
		urls.push(
			`  <url>\n    <loc>${escapeXml(loc)}</loc>\n    <changefreq>${route.changefreq}</changefreq>\n    <priority>${route.priority}</priority>\n  </url>`
		);
	}

	for (const item of activeListings) {
		const segment = encodeURIComponent(item.slug?.trim() || item.id);
		const loc = `${baseUrl}/item/${segment}`;
		const lastmod = formatLastMod(item.updatedAt);
		const lastmodTag = lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : '';
		urls.push(
			`  <url>\n    <loc>${escapeXml(loc)}</loc>${lastmodTag}\n    <changefreq>weekly</changefreq>\n    <priority>0.8</priority>\n  </url>`
		);
	}

	const xml = [
		'<?xml version="1.0" encoding="UTF-8"?>',
		'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
		...urls,
		'</urlset>',
		''
	].join('\n');

	return new Response(xml, {
		status: 200,
		headers: {
			'Content-Type': 'application/xml; charset=utf-8',
			'Cache-Control': 'public, max-age=300'
		}
	});
};
