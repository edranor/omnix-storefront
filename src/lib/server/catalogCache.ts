// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { desc, eq, or, sql } from 'drizzle-orm';
import type { ListingItemDetails, ListingPricing } from '$lib/server/adapters/StoreAdapter';
import { getDb } from '$lib/server/db';
import { listings } from '$lib/server/db/schema';
import { invalidateSlowMetricsCache } from '$lib/server/metrics';
import { formatNumismaticTitle } from '$lib/utils/numismatics';
import type { CategorySummary, CountrySummary } from '../../routes/+layout.server';

export interface CatalogEntry {
	id: string;
	slug: string;
	sku: string | null;
	inventoryItemId: string;
	status: string;
	targetChannel: string;
	externalListingId: string | null;
	externalUrl: string | null;
	askingPrice: number;
	currency: string;
	pricing: ListingPricing;
	item: ListingItemDetails;
	updatedAt: string;
	searchHaystack: string;
}

interface CachedCatalogSnapshot {
	dbRef: unknown;
	signature: string;
	entries: CatalogEntry[];
	layoutCategories: CategorySummary[];
	layoutCountries: CountrySummary[];
}

let cachedSnapshot: CachedCatalogSnapshot | null = null;

export function invalidateCatalogCache(): void {
	cachedSnapshot = null;
	invalidateSlowMetricsCache();
}

function formatCategoryLabel(code: string): string {
	const known: Record<string, string> = {
		COINS: 'Coins',
		BANKNOTES: 'Banknotes',
		STAMPS: 'Stamps',
		MEDALS: 'Medals',
		TOKENS: 'Tokens',
		BULLION: 'Bullion',
		POSTCARDS: 'Postcards'
	};
	return known[code] || code.charAt(0) + code.slice(1).toLowerCase();
}

function buildSearchHaystack(item: ListingItemDetails): string {
	const countryLabel = item.countryName || item.countryCode || '';
	const itemSection = item.section || (item.attributes?.section as string | undefined) || '';
	const itemSet = item.set || (item.attributes?.set as string | undefined) || '';
	const itemTheme = item.theme || (item.attributes?.theme as string | undefined) || '';
	const refs = (item.catalogReferences || [])
		.map((r) => `${r.publisher} ${r.code} ${r.publisher}#${r.code}`)
		.join(' ');
	const attrsText = Object.values(item.attributes || {}).join(' ');
	const certText = item.certification
		? `${item.certification.service} ${item.certification.grade} ${item.certification.certNumber}`
		: '';
	return `${item.title} ${countryLabel} ${itemSection} ${itemSet} ${itemTheme} ${item.issueYear || ''} ${item.faceValue || ''} ${item.faceValueInscription || ''} ${item.conditionName || ''} ${item.conditionCode || ''} ${item.additionalText || ''} ${item.sellerNotes || ''} ${item.sku || ''} ${refs} ${attrsText} ${certText}`.toLowerCase();
}

export function getCatalogSnapshot(): CachedCatalogSnapshot {
	const db = getDb();

	const sigRow = db
		.select({
			total: sql<number>`count(*)`,
			activeCount: sql<number>` coalesce(sum(case when ${listings.status} = 'ACTIVE' then 1 else 0 end), 0)`,
			maxUpdatedAt: sql<string | null>`max(${listings.updatedAt})`
		})
		.from(listings)
		.where(or(eq(listings.status, 'ACTIVE'), eq(listings.status, 'RESERVED')))
		.get();

	const signature = `${sigRow?.total ?? 0}:${sigRow?.activeCount ?? 0}:${sigRow?.maxUpdatedAt ?? ''}`;

	if (cachedSnapshot && cachedSnapshot.dbRef === db && cachedSnapshot.signature === signature) {
		return cachedSnapshot;
	}

	const rows = db
		.select()
		.from(listings)
		.where(or(eq(listings.status, 'ACTIVE'), eq(listings.status, 'RESERVED')))
		.orderBy(desc(listings.updatedAt))
		.all();

	const categoryCounts = new Map<string, number>();
	const countryCounts = new Map<string, { code: string; name: string; count: number }>();
	const entries: CatalogEntry[] = [];

	for (const r of rows) {
		try {
			const pricing = JSON.parse(r.pricingJson) as ListingPricing;
			const item = JSON.parse(r.itemJson) as ListingItemDetails;
			if (item.title) {
				item.title = formatNumismaticTitle(item.title, item.countryName);
			}

			const code = (item.categoryCode || 'OTHER').toUpperCase();
			categoryCounts.set(code, (categoryCounts.get(code) || 0) + 1);

			const countryLabel = item.countryName || item.countryCode;
			if (countryLabel) {
				const existing = countryCounts.get(countryLabel);
				if (existing) {
					existing.count++;
				} else {
					countryCounts.set(countryLabel, {
						code: item.countryCode || countryLabel,
						name: countryLabel,
						count: 1
					});
				}
			}

			entries.push({
				id: r.id,
				slug: r.slug || r.id,
				sku: r.sku,
				inventoryItemId: r.inventoryItemId,
				status: r.status,
				targetChannel: r.targetChannel,
				externalListingId: r.externalListingId,
				externalUrl: r.externalUrl,
				askingPrice: r.askingPrice,
				currency: r.currency,
				pricing,
				item,
				updatedAt: r.updatedAt,
				searchHaystack: buildSearchHaystack(item)
			});
		} catch {
			// Ignore malformed row
		}
	}

	const distinctCategories = Array.from(categoryCounts.entries())
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([code, count]) => ({
			id: code,
			label: formatCategoryLabel(code),
			count
		}));

	const layoutCategories: CategorySummary[] =
		distinctCategories.length > 1
			? [{ id: 'ALL', label: 'All Items', count: entries.length }, ...distinctCategories]
			: distinctCategories;

	const layoutCountries: CountrySummary[] = Array.from(countryCounts.values()).sort((a, b) =>
		a.name.localeCompare(b.name)
	);

	cachedSnapshot = {
		dbRef: db,
		signature,
		entries,
		layoutCategories,
		layoutCountries
	};

	return cachedSnapshot;
}
