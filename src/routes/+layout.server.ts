import type { LayoutServerLoad } from './$types';
import { getDb, getStorefrontConfigPayload } from '$lib/server/db';
import { listings } from '$lib/server/db/schema';
import { eq, or } from 'drizzle-orm';

export interface CategorySummary {
	id: string;
	label: string;
	count: number;
}

export interface CountrySummary {
	code: string;
	name: string;
	count: number;
}

export const load: LayoutServerLoad = async ({ locals }) => {
	const storefront = getStorefrontConfigPayload();
	const db = getDb();

	// Dynamically discover categories and countries from active and reserved inventory
	const rows = db
		.select({ itemJson: listings.itemJson })
		.from(listings)
		.where(or(eq(listings.status, 'ACTIVE'), eq(listings.status, 'RESERVED')))
		.all();

	const categoryCounts = new Map<string, number>();
	const countryCounts = new Map<string, { code: string; name: string; count: number }>();
	let totalCount = 0;

	for (const row of rows) {
		try {
			const item = JSON.parse(row.itemJson);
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

			totalCount++;
		} catch {
			// ignore corrupt json
		}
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

	// Distinct non-'ALL' categories
	const distinctCategories = Array.from(categoryCounts.entries())
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([code, count]) => ({
			id: code,
			label: formatCategoryLabel(code),
			count
		}));

	const categories: CategorySummary[] =
		distinctCategories.length > 1
			? [{ id: 'ALL', label: 'All Items', count: totalCount }, ...distinctCategories]
			: distinctCategories;

	const countries: CountrySummary[] = Array.from(countryCounts.values()).sort((a, b) =>
		a.name.localeCompare(b.name)
	);

	return {
		storefront,
		categories,
		countries,
		customer: locals.customer ?? null
	};
};
