// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { PageServerLoad } from './$types';
import type { CategoryFacet, CountryFacet, PriceFacet } from '$lib/components/CatalogSidebar.svelte';
import type { ListingItemDetails } from '$lib/server/adapters/StoreAdapter';
import { getCatalogSnapshot, type CatalogEntry } from '$lib/server/catalogCache';
import { getPublicStorefrontConfigPayload } from '$lib/server/db';
import { recordZeroResultSearch } from '$lib/server/metrics';
import { getCountryFlagUrl } from '$lib/utils/countryFlags';
import { compareNumismaticSections } from '$lib/utils/numismatics';
import { computePriceFacets } from '$lib/utils/priceBands';

function hasImages(item: ListingItemDetails): boolean {
	return (
		Array.isArray(item.imageHashes) &&
		item.imageHashes.length > 0 &&
		Boolean(item.imageHashes[0]?.hash)
	);
}

const ALLOWED_PER_PAGE = new Set([12, 24, 48, 96]);

export const load: PageServerLoad = async ({ url }) => {
	const snapshot = getCatalogSnapshot();
	const allCatalog = snapshot.entries;
	const storefront = getPublicStorefrontConfigPayload();

	const selectedCategory = (url.searchParams.get('category') || 'ALL').toUpperCase();
	const selectedCountry = url.searchParams.get('country') || 'ALL';
	const selectedSection = url.searchParams.get('section') || 'ALL';
	const selectedSet = url.searchParams.get('set') || 'ALL';
	const selectedTheme = url.searchParams.get('theme') || 'ALL';
	const viewParam = url.searchParams.get('view') || '';
	const searchQuery = url.searchParams.get('q') || '';
	const minPrice = url.searchParams.get('minPrice') || '';
	const maxPrice = url.searchParams.get('maxPrice') || '';
	const sortBy = url.searchParams.get('sort') || 'newest';

	const rawPerPage = parseInt(url.searchParams.get('perPage') || '12', 10);
	const itemsPerPage = ALLOWED_PER_PAGE.has(rawPerPage) ? rawPerPage : 12;
	const rawPage = parseInt(url.searchParams.get('page') || '1', 10);
	const requestedPage = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;

	const activeView: 'countries' | 'new-arrivals' | 'items' = (() => {
		if (viewParam === 'new-arrivals' && selectedCountry === 'ALL') {
			return 'new-arrivals';
		}
		if (
			selectedCountry === 'ALL' &&
			selectedSection === 'ALL' &&
			selectedSet === 'ALL' &&
			selectedTheme === 'ALL' &&
			!searchQuery.trim() &&
			!minPrice &&
			!maxPrice
		) {
			return 'countries';
		}
		return 'items';
	})();

	// 1. Category Facets
	const catCounts: Record<string, number> = {};
	for (const entry of allCatalog) {
		const cat = (entry.item.categoryCode || 'OTHER').toUpperCase();
		catCounts[cat] = (catCounts[cat] || 0) + 1;
	}
	const categoryFacets: CategoryFacet[] = Object.entries(catCounts)
		.map(([code, count]) => ({
			code,
			label: code.charAt(0) + code.slice(1).toLowerCase(),
			count
		}))
		.sort((a, b) => b.count - a.count);

	// 2. Country & Hierarchical Section Facets
	const categoryFiltered =
		selectedCategory === 'ALL'
			? allCatalog
			: allCatalog.filter((e) => (e.item.categoryCode || '').toUpperCase() === selectedCategory);

	const countryMap = new Map<
		string,
		{ count: number; code?: string; sections: Map<string, number> }
	>();

	for (const entry of categoryFiltered) {
		const item = entry.item;
		const country = item.countryName || item.countryCode || 'Other';
		const section = item.section || (item.attributes?.section as string | undefined);

		let cData = countryMap.get(country);
		if (!cData) {
			cData = { count: 0, code: item.countryCode, sections: new Map() };
			countryMap.set(country, cData);
		}
		cData.count++;
		if (!cData.code && item.countryCode && item.countryCode.length === 2) {
			cData.code = item.countryCode;
		}
		if (section) {
			cData.sections.set(section, (cData.sections.get(section) || 0) + 1);
		}
	}

	const countryFacets: CountryFacet[] = [];
	for (const [name, cData] of countryMap.entries()) {
		const sections = Array.from(cData.sections.entries())
			.map(([sName, sCount]) => ({ name: sName, count: sCount }))
			.sort((a, b) => compareNumismaticSections(a.name, b.name));

		countryFacets.push({
			name,
			count: cData.count,
			flagUrl: getCountryFlagUrl(name, cData.code),
			sections
		});
	}
	countryFacets.sort((a, b) => a.name.localeCompare(b.name));

	// 3. Price Facets
	const priceRelevant =
		selectedCountry === 'ALL'
			? categoryFiltered
			: categoryFiltered.filter(
					(e) => (e.item.countryName || e.item.countryCode) === selectedCountry
				);
	const priceFacets: PriceFacet[] = computePriceFacets(
		priceRelevant,
		storefront.priceBands,
		'£'
	);

	// 4. Advanced Search Options (Sections, Sets, Themes)
	const sectionsSet = new Set<string>();
	const setsSet = new Set<string>();
	const themesSet = new Set<string>();

	for (const entry of categoryFiltered) {
		const item = entry.item;
		const country = item.countryName || item.countryCode;
		if (selectedCountry === 'ALL' || country === selectedCountry) {
			const section = item.section || (item.attributes?.section as string | undefined);
			if (section) sectionsSet.add(section);

			if (selectedSection === 'ALL' || section === selectedSection) {
				const s = item.set || (item.attributes?.set as string | undefined);
				if (s) setsSet.add(s);
			}
		}
		const theme = item.theme || (item.attributes?.theme as string | undefined);
		if (theme) themesSet.add(theme);
	}

	const catalogOptions = {
		sections: Array.from(sectionsSet).sort(compareNumismaticSections),
		sets: Array.from(setsSet).sort(),
		themes: Array.from(themesSet).sort()
	};

	// 5. Illustrated New Arrivals (latest 48 items with images)
	const illustratedNewArrivals: CatalogEntry[] = [];
	for (const entry of categoryFiltered) {
		if (entry.status !== 'ACTIVE' && entry.status !== 'RESERVED') continue;
		if (!hasImages(entry.item)) continue;
		illustratedNewArrivals.push(entry);
		if (illustratedNewArrivals.length >= 48) break;
	}
	const newArrivalsCount = illustratedNewArrivals.length;

	// If on the Country & Territory Index view, do not send item listings over the network
	if (activeView === 'countries') {
		return {
			paginatedListings: [],
			totalCount: allCatalog.length,
			newArrivalsCount,
			totalFilteredCount: 0,
			currentPage: 1,
			itemsPerPage,
			totalPages: 1,
			categoryFacets,
			countryFacets,
			priceFacets,
			catalogOptions
		};
	}

	// 6. Filter listings for the active item view
	const q = searchQuery.trim().toLowerCase();
	const minVal = minPrice ? parseFloat(minPrice) : null;
	const maxVal = maxPrice ? parseFloat(maxPrice) : null;
	const sourceCatalog =
		activeView === 'new-arrivals' ? illustratedNewArrivals : categoryFiltered;

	const filteredListings = sourceCatalog.filter((entry) => {
		const { item, status, askingPrice } = entry;
		if (status !== 'ACTIVE' && status !== 'RESERVED') return false;

		const countryLabel = item.countryName || item.countryCode;
		if (selectedCountry !== 'ALL' && countryLabel !== selectedCountry) return false;

		const itemSection = item.section || (item.attributes?.section as string | undefined);
		if (selectedSection !== 'ALL' && itemSection !== selectedSection) return false;

		const itemSet = item.set || (item.attributes?.set as string | undefined);
		if (selectedSet !== 'ALL' && itemSet !== selectedSet) return false;

		const itemTheme = item.theme || (item.attributes?.theme as string | undefined);
		if (selectedTheme !== 'ALL' && itemTheme !== selectedTheme) return false;

		if (minVal !== null && !isNaN(minVal) && askingPrice < minVal) return false;
		if (maxVal !== null && !isNaN(maxVal) && askingPrice > maxVal) return false;

		if (q && !entry.searchHaystack.includes(q)) return false;

		return true;
	});

	if (q && filteredListings.length === 0) {
		recordZeroResultSearch(searchQuery);
	}

	// 7. Sort filtered listings
	const sortedListings = [...filteredListings];
	switch (sortBy) {
		case 'price-asc':
			sortedListings.sort((a, b) => a.askingPrice - b.askingPrice);
			break;
		case 'price-desc':
			sortedListings.sort((a, b) => b.askingPrice - a.askingPrice);
			break;
		case 'year-asc':
			sortedListings.sort((a, b) => (a.item.issueYear ?? 9999) - (b.item.issueYear ?? 9999));
			break;
		case 'year-desc':
			sortedListings.sort((a, b) => (b.item.issueYear ?? -9999) - (a.item.issueYear ?? -9999));
			break;
		case 'title-asc':
			sortedListings.sort((a, b) => a.item.title.localeCompare(b.item.title));
			break;
		case 'section-asc':
			sortedListings.sort((a, b) => {
				const sA = a.item.section || (a.item.attributes?.section as string) || '';
				const sB = b.item.section || (b.item.attributes?.section as string) || '';
				const cmp = compareNumismaticSections(sA, sB);
				if (cmp !== 0) return cmp;
				const yA = a.item.issueYear ?? 9999;
				const yB = b.item.issueYear ?? 9999;
				if (yA !== yB) return yA - yB;
				return a.item.title.localeCompare(b.item.title);
			});
			break;
		case 'newest':
		default:
			break;
	}

	// 8. Slice ONLY the requested page of items to send to the browser
	const totalFilteredCount = sortedListings.length;
	const totalPages = Math.max(1, Math.ceil(totalFilteredCount / itemsPerPage));
	const currentPage = Math.min(requestedPage, totalPages);
	const start = (currentPage - 1) * itemsPerPage;

	const paginatedListings = sortedListings
		.slice(start, start + itemsPerPage)
		.map(({ searchHaystack: _sh, ...rest }) => rest);

	return {
		paginatedListings,
		totalCount: allCatalog.length,
		newArrivalsCount,
		totalFilteredCount,
		currentPage,
		itemsPerPage,
		totalPages,
		categoryFacets,
		countryFacets,
		priceFacets,
		catalogOptions
	};
};
