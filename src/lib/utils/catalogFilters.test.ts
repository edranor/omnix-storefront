// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
	buildClearNarrowingFiltersUrl,
	buildEmptyStateResetUrl,
	resolveActiveCategoryFacet
} from './catalogFilters';

describe('catalogFilters reset helpers', () => {
	const sampleFacets = [
		{ code: 'COINS', label: 'Coins', count: 120 },
		{ code: 'STAMPS', label: 'Stamps', count: 18 },
		{ code: 'BANKNOTES', label: 'Banknotes', count: 0 }
	];

	it('retains STAMPS category when resetting after switching from Coins + Ireland', () => {
		expect(buildEmptyStateResetUrl('?category=STAMPS&country=Ireland', sampleFacets)).toBe(
			'/?category=STAMPS'
		);
	});

	it('clears all narrowing filters while keeping category, sort, and perPage', () => {
		const url = buildClearNarrowingFiltersUrl(
			'?category=STAMPS&country=Ireland&section=Edward+VII&set=Set1&theme=Royalty&view=new-arrivals&q=penny&minPrice=5&maxPrice=25&page=3&sort=price-asc&perPage=24'
		);
		const parsed = new URL(`http://localhost${url}`);
		expect(parsed.pathname).toBe('/');
		expect(parsed.searchParams.get('category')).toBe('STAMPS');
		expect(parsed.searchParams.get('sort')).toBe('price-asc');
		expect(parsed.searchParams.get('perPage')).toBe('24');
		for (const cleared of ['country', 'section', 'set', 'theme', 'view', 'q', 'minPrice', 'maxPrice', 'page']) {
			expect(parsed.searchParams.has(cleared)).toBe(false);
		}
	});

	it('resets to / when no category is selected or category is ALL', () => {
		expect(buildEmptyStateResetUrl('?country=Ireland&q=penny', sampleFacets)).toBe('/');
		expect(buildEmptyStateResetUrl('?category=ALL&country=Ireland', sampleFacets)).toBe('/');
	});

	it('resets to / when category is missing from facets or has zero items', () => {
		expect(buildEmptyStateResetUrl('?category=MEDALS&country=Ireland', sampleFacets)).toBe('/');
		expect(buildEmptyStateResetUrl('?category=BANKNOTES&country=Ireland', sampleFacets)).toBe('/');
	});

	it('matches category facets case-insensitively and preserves the category query parameter', () => {
		const facet = resolveActiveCategoryFacet('stamps', sampleFacets);
		expect(facet).toEqual({ code: 'STAMPS', label: 'Stamps', count: 18 });
		expect(buildEmptyStateResetUrl('?category=stamps&country=Ireland', sampleFacets)).toBe(
			'/?category=stamps'
		);
	});
});
