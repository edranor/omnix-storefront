// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

export const NARROWING_FILTER_PARAMS = [
	'country',
	'section',
	'set',
	'theme',
	'view',
	'q',
	'minPrice',
	'maxPrice',
	'page'
] as const;

export interface CategoryFacetLike {
	code: string;
	label: string;
	count: number;
}

/**
 * Builds a catalog URL that clears narrowing filters while keeping category, sort, and perPage intact.
 */
export function buildClearNarrowingFiltersUrl(search: string): string {
	const params = new URLSearchParams(search);
	for (const key of NARROWING_FILTER_PARAMS) {
		params.delete(key);
	}
	const qs = params.toString();
	return qs ? `/?${qs}` : '/';
}

/**
 * Resolves the active category facet for [selectedCategory] when it exists with at least one item.
 */
export function resolveActiveCategoryFacet<T extends CategoryFacetLike>(
	selectedCategory: string,
	categoryFacets: ReadonlyArray<T>
): T | undefined {
	const normalized = selectedCategory.trim().toUpperCase();
	if (!normalized || normalized === 'ALL') {
		return undefined;
	}
	return categoryFacets.find(
		(facet) => facet.code.trim().toUpperCase() === normalized && facet.count > 0
	);
}

/**
 * Builds the target reset URL for empty catalog filter states, preserving an active non-empty category.
 */
export function buildEmptyStateResetUrl(
	search: string,
	categoryFacets: ReadonlyArray<CategoryFacetLike>
): string {
	const params = new URLSearchParams(search);
	const category = params.get('category') || 'ALL';
	if (resolveActiveCategoryFacet(category, categoryFacets)) {
		return buildClearNarrowingFiltersUrl(search);
	}
	return '/';
}
