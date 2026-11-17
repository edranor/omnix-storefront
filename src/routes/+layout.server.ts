import type { LayoutServerLoad } from './$types';
import { getPublicStorefrontConfigPayload } from '$lib/server/db';
import { getCatalogSnapshot } from '$lib/server/catalogCache';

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
	const storefront = getPublicStorefrontConfigPayload();
	const snapshot = getCatalogSnapshot();

	return {
		storefront,
		categories: snapshot.layoutCategories,
		countries: snapshot.layoutCountries,
		customer: locals.customer ?? null
	};
};
