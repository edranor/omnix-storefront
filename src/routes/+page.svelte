<script lang="ts">
	import { goto } from '$app/navigation';
	import ListingCard from '$lib/components/ListingCard.svelte';
	import CoinLightboxModal from '$lib/components/CoinLightboxModal.svelte';
	import AdvancedSearchModal from '$lib/components/AdvancedSearchModal.svelte';
	import CatalogSidebar from '$lib/components/CatalogSidebar.svelte';
	import type { CategoryFacet, CountryFacet, PriceFacet } from '$lib/components/CatalogSidebar.svelte';
	import type { ListingItemDetails } from '$lib/server/adapters/StoreAdapter';
	import { page } from '$app/state';
	import { advancedSearchModalOpen } from '$lib/stores/uiState';
	import { compareNumismaticSections } from '$lib/utils/numismatic';
	import { computePriceFacets } from '$lib/utils/priceBands';

	let { data } = $props();

	// Reactive URL parameters directly derived from SvelteKit $page
	const selectedCategory = $derived((page.url.searchParams.get('category') || 'ALL').toUpperCase());
	const selectedCountry = $derived(page.url.searchParams.get('country') || 'ALL');
	const selectedSection = $derived(page.url.searchParams.get('section') || 'ALL');
	const searchQuery = $derived(page.url.searchParams.get('q') || '');
	const minPrice = $derived(page.url.searchParams.get('minPrice') || '');
	const maxPrice = $derived(page.url.searchParams.get('maxPrice') || '');
	const sortBy = $derived(page.url.searchParams.get('sort') || 'newest');

	let selectedSet = $state('ALL');
	let selectedTheme = $state('ALL');
	let layoutMode: 'grid' | 'list' = $state('grid');
	let isMobileFilterOpen = $state(false);
	let isSidebarVisible = $state(true);

	function clearCategory() {
		const params = new URLSearchParams(page.url.search);
		params.delete('category');
		const qs = params.toString();
		goto(qs ? `/?${qs}` : '/', { reset: false });
	}

	function clearCountry() {
		const params = new URLSearchParams(page.url.search);
		params.delete('country');
		params.delete('section');
		const qs = params.toString();
		goto(qs ? `/?${qs}` : '/', { reset: false });
	}

	function clearSection() {
		const params = new URLSearchParams(page.url.search);
		params.delete('section');
		const qs = params.toString();
		goto(qs ? `/?${qs}` : '/', { reset: false });
	}

	function clearSearchQuery() {
		const params = new URLSearchParams(page.url.search);
		params.delete('q');
		const qs = params.toString();
		goto(qs ? `/?${qs}` : '/', { reset: false });
	}

	function handleSortChange(newSort: string) {
		const params = new URLSearchParams(page.url.search);
		if (newSort && newSort !== 'newest') {
			params.set('sort', newSort);
		} else {
			params.delete('sort');
		}
		const qs = params.toString();
		goto(qs ? `/?${qs}` : '/', { reset: false });
	}

	function updatePriceFilter(min: string, max: string) {
		const params = new URLSearchParams(page.url.search);
		if (min.trim()) {
			params.set('minPrice', min.trim());
		} else {
			params.delete('minPrice');
		}
		if (max.trim()) {
			params.set('maxPrice', max.trim());
		} else {
			params.delete('maxPrice');
		}
		const qs = params.toString();
		goto(qs ? `/?${qs}` : '/', { reset: false });
	}

	function clearPriceFilter() {
		const params = new URLSearchParams(page.url.search);
		params.delete('minPrice');
		params.delete('maxPrice');
		const qs = params.toString();
		goto(qs ? `/?${qs}` : '/', { reset: false });
	}

	function resetFilters() {
		selectedSet = 'ALL';
		selectedTheme = 'ALL';
		goto('/', { reset: false });
	}

	const activeFilterCount = $derived.by(() => {
		let count = 0;
		if (selectedCategory !== 'ALL') count++;
		if (selectedCountry !== 'ALL') count++;
		if (selectedSection !== 'ALL') count++;
		if (minPrice || maxPrice) count++;
		if (selectedSet !== 'ALL') count++;
		if (selectedTheme !== 'ALL') count++;
		if (searchQuery.trim()) count++;
		return count;
	});

	const hasDeepFilters = $derived(
		selectedSet !== 'ALL' || selectedTheme !== 'ALL'
	);
	const hasActiveFilters = $derived(activeFilterCount > 0);

	// Advanced Search modal state (connected to store for header trigger)
	let isAdvancedOpen = $state(false);
	$effect(() => {
		const unsubscribe = advancedSearchModalOpen.subscribe((val) => {
			isAdvancedOpen = val;
		});
		return unsubscribe;
	});

	// Lightbox Modal state
	let lightboxOpen = $state(false);
	let lightboxItem = $state<ListingItemDetails | null>(null);
	let lightboxPrice = $state<number | undefined>(undefined);
	let lightboxCurrency = $state<string>('GBP');
	let lightboxStatus = $state<string>('ACTIVE');
	let lightboxSlug = $state<string | undefined>(undefined);

	function openLightbox(item: ListingItemDetails, askingPrice: number, currency: string, slug?: string) {
		lightboxItem = item;
		lightboxPrice = askingPrice;
		lightboxCurrency = currency;
		lightboxSlug = slug;
		lightboxOpen = true;
	}

	// Pagination state
	let currentPage = $state(1);
	let itemsPerPage = $state(48);

	// Reset page to 1 whenever any filtering constraint changes
	$effect(() => {
		const _cat = selectedCategory;
		const _cou = selectedCountry;
		const _sec = selectedSection;
		const _set = selectedSet;
		const _thm = selectedTheme;
		const _q = searchQuery;
		const _min = minPrice;
		const _max = maxPrice;
		const _sort = sortBy;
		currentPage = 1;
	});

	// Faceted taxonomy for Sidebar: Departments / Categories
	const categoryFacets = $derived.by((): CategoryFacet[] => {
		const counts: Record<string, number> = {};
		for (const entry of data.catalog) {
			const cat = (entry.item.categoryCode || 'OTHER').toUpperCase();
			counts[cat] = (counts[cat] || 0) + 1;
		}
		return Object.entries(counts)
			.map(([code, count]) => ({
				code,
				label: code.charAt(0) + code.slice(1).toLowerCase(),
				count
			}))
			.sort((a, b) => b.count - a.count);
	});

	// Faceted taxonomy for Sidebar: Countries & Hierarchical Sections
	const countryFacets = $derived.by((): CountryFacet[] => {
		const relevantItems = selectedCategory === 'ALL'
			? data.catalog
			: data.catalog.filter((e) => (e.item.categoryCode || '').toUpperCase() === selectedCategory);

		const countryMap = new Map<string, { count: number; sections: Map<string, number> }>();

		for (const entry of relevantItems) {
			const item = entry.item;
			const country = item.countryName || item.countryCode || 'Other';
			const section = item.section || (item.attributes?.section as string | undefined);

			if (!countryMap.has(country)) {
				countryMap.set(country, { count: 0, sections: new Map() });
			}
			const cData = countryMap.get(country)!;
			cData.count++;

			if (section) {
				cData.sections.set(section, (cData.sections.get(section) || 0) + 1);
			}
		}

		const result: CountryFacet[] = [];
		for (const [name, cData] of countryMap.entries()) {
			const sections = Array.from(cData.sections.entries())
				.map(([sName, sCount]) => ({ name: sName, count: sCount }))
				.sort((a, b) => compareNumismaticSections(a.name, b.name));

			result.push({
				name,
				count: cData.count,
				sections
			});
		}

		// Sort countries alphabetically (A to Z)
		return result.sort((a, b) => a.name.localeCompare(b.name));
	});

	// Faceted taxonomy for Sidebar: Price ranges (Configurable via store settings or dynamically calculated)
	const priceFacets = $derived.by((): PriceFacet[] => {
		const relevantItems = data.catalog.filter((e) => {
			if (selectedCategory !== 'ALL' && (e.item.categoryCode || '').toUpperCase() !== selectedCategory) return false;
			if (selectedCountry !== 'ALL' && (e.item.countryName || e.item.countryCode) !== selectedCountry) return false;
			return true;
		});

		return computePriceFacets(
			relevantItems,
			data.storefront?.priceBands,
			'£'
		);
	});

	// Options for deep AdvancedSearchModal (Sets, Themes, Sections)
	const catalogOptions = $derived.by(() => {
		const sections = new Set<string>();
		const sets = new Set<string>();
		const themes = new Set<string>();

		for (const entry of data.catalog) {
			const item = entry.item;
			if (selectedCategory !== 'ALL' && (item.categoryCode || '').toUpperCase() !== selectedCategory.toUpperCase()) continue;

			const country = item.countryName || item.countryCode;
			if (selectedCountry === 'ALL' || country === selectedCountry) {
				const section = item.section || (item.attributes?.section as string | undefined);
				if (section) sections.add(section);

				if (selectedSection === 'ALL' || section === selectedSection) {
					const s = item.set || (item.attributes?.set as string | undefined);
					if (s) sets.add(s);
				}
			}

			const theme = item.theme || (item.attributes?.theme as string | undefined);
			if (theme) themes.add(theme);
		}

		return {
			sections: Array.from(sections).sort(compareNumismaticSections),
			sets: Array.from(sets).sort(),
			themes: Array.from(themes).sort()
		};
	});

	const filteredListings = $derived.by(() => {
		const q = searchQuery.trim().toLowerCase();
		const minVal = minPrice ? parseFloat(minPrice) : null;
		const maxVal = maxPrice ? parseFloat(maxPrice) : null;

		return data.catalog.filter((entry) => {
			const { item, status, askingPrice } = entry;
			// Never show sold or ended items to customers
			if (status !== 'ACTIVE') return false;
			if (selectedCategory !== 'ALL' && (item.categoryCode || '').toUpperCase() !== selectedCategory.toUpperCase()) return false;

			const countryLabel = item.countryName || item.countryCode;
			if (selectedCountry !== 'ALL' && countryLabel !== selectedCountry) return false;

			const itemSection = item.section || (item.attributes?.section as string | undefined);
			if (selectedSection !== 'ALL' && itemSection !== selectedSection) return false;

			const itemSet = item.set || (item.attributes?.set as string | undefined);
			if (selectedSet !== 'ALL' && itemSet !== selectedSet) return false;

			const itemTheme = item.theme || (item.attributes?.theme as string | undefined);
			if (selectedTheme !== 'ALL' && itemTheme !== selectedTheme) return false;

			// Price Range Filter
			if (minVal !== null && !isNaN(minVal) && askingPrice < minVal) return false;
			if (maxVal !== null && !isNaN(maxVal) && askingPrice > maxVal) return false;

			if (q) {
				const refs = (item.catalogReferences || [])
					.map((r) => `${r.publisher} ${r.code} ${r.publisher}#${r.code}`)
					.join(' ');
				const attrsText = Object.values(item.attributes || {}).join(' ');
				const certText = item.certification
					? `${item.certification.service} ${item.certification.grade} ${item.certification.certNumber}`
					: '';
				const haystack =
					`${item.title} ${countryLabel} ${itemSection || ''} ${itemSet || ''} ${itemTheme || ''} ${item.issueYear || ''} ${item.faceValue || ''} ${item.conditionName || ''} ${refs} ${attrsText} ${certText}`.toLowerCase();
				if (!haystack.includes(q)) return false;
			}

			return true;
		});
	});

	// Sorted listings based on selected sort option
	const sortedListings = $derived.by(() => {
		const list = [...filteredListings];
		switch (sortBy) {
			case 'price-asc':
				return list.sort((a, b) => a.askingPrice - b.askingPrice);
			case 'price-desc':
				return list.sort((a, b) => b.askingPrice - a.askingPrice);
			case 'year-asc':
				return list.sort((a, b) => {
					const yA = a.item.issueYear ?? 9999;
					const yB = b.item.issueYear ?? 9999;
					return yA - yB;
				});
			case 'year-desc':
				return list.sort((a, b) => {
					const yA = a.item.issueYear ?? -9999;
					const yB = b.item.issueYear ?? -9999;
					return yB - yA;
				});
			case 'title-asc':
				return list.sort((a, b) => a.item.title.localeCompare(b.item.title));
			case 'section-asc':
				return list.sort((a, b) => {
					const sA = a.item.section || (a.item.attributes?.section as string) || '';
					const sB = b.item.section || (b.item.attributes?.section as string) || '';
					const cmp = compareNumismaticSections(sA, sB);
					if (cmp !== 0) return cmp;
					const yA = a.item.issueYear ?? 9999;
					const yB = b.item.issueYear ?? 9999;
					if (yA !== yB) return yA - yB;
					return a.item.title.localeCompare(b.item.title);
				});
			case 'newest':
			default:
				return list;
		}
	});

	const totalPages = $derived(Math.max(1, Math.ceil(sortedListings.length / itemsPerPage)));

	const paginatedListings = $derived.by(() => {
		const start = (currentPage - 1) * itemsPerPage;
		return sortedListings.slice(start, start + itemsPerPage);
	});

	function changePage(page: number) {
		if (page < 1 || page > totalPages) return;
		currentPage = page;
		if (typeof window !== 'undefined') {
			window.scrollTo({ top: 0, behavior: 'smooth' });
		}
	}

	function getVisiblePages(current: number, total: number): (number | '...')[] {
		if (total <= 7) {
			return Array.from({ length: total }, (_, i) => i + 1);
		}
		if (current <= 4) {
			return [1, 2, 3, 4, 5, '...', total];
		}
		if (current >= total - 3) {
			return [1, '...', total - 4, total - 3, total - 2, total - 1, total];
		}
		return [1, '...', current - 1, current, current + 1, '...', total];
	}
</script>

<svelte:head>
	<title>{data.storefront.branding.storeName} — Omnix Storefront</title>
	<meta name="description" content={data.storefront.branding.tagline} />
</svelte:head>

<!-- Advanced Search Modal (Triggered from header or inline toolbar) -->
<AdvancedSearchModal
	open={isAdvancedOpen}
	selectedSection={selectedSection}
	{selectedSet}
	{selectedTheme}
	{minPrice}
	{maxPrice}
	pricePresets={priceFacets.map((pf) => ({ label: pf.label, min: pf.min, max: pf.max }))}
	sections={catalogOptions.sections}
	sets={catalogOptions.sets}
	themes={catalogOptions.themes}
	onApply={(sec, st, thm, minP, maxP) => {
		selectedSet = st;
		selectedTheme = thm;
		const params = new URLSearchParams(page.url.search);
		if (sec && sec !== 'ALL') params.set('section', sec);
		else params.delete('section');
		if (minP) params.set('minPrice', minP);
		else params.delete('minPrice');
		if (maxP) params.set('maxPrice', maxP);
		else params.delete('maxPrice');
		const qs = params.toString();
		goto(qs ? `/?${qs}` : '/', { reset: false });
	}}
	onClose={() => {
		isAdvancedOpen = false;
		advancedSearchModalOpen.set(false);
	}}
/>

<!-- Mobile Slide-over Filter Drawer (Available on < lg viewports) -->
{#if isMobileFilterOpen}
	<div class="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true">
		<!-- Backdrop -->
		<!-- svelte-ignore a11y_click_events_have_key_events -->
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="fixed inset-0 bg-stone-900/50 backdrop-blur-xs transition-opacity animate-in fade-in duration-150"
			onclick={() => (isMobileFilterOpen = false)}
		></div>

		<!-- Drawer Panel -->
		<div class="relative ml-auto flex h-full w-full max-w-xs flex-col overflow-y-auto bg-white p-5 shadow-2xl animate-in slide-in-from-right duration-200">
			<CatalogSidebar
				categories={categoryFacets}
				countries={countryFacets}
				{priceFacets}
				totalCount={data.catalog.length}
				{selectedCategory}
				{selectedCountry}
				{selectedSection}
				{minPrice}
				{maxPrice}
				onCloseDrawer={() => (isMobileFilterOpen = false)}
			/>
		</div>
	</div>
{/if}

<!-- 2-Column Catalog Layout: Sticky Sidebar (Desktop) + Main Catalog Content -->
<div class="flex items-start gap-7">
	<!-- Desktop Faceted Sticky Sidebar (w-60 / w-64) -->
	{#if isSidebarVisible}
		<aside class="hidden lg:block lg:w-60 xl:w-64 shrink-0 sticky top-[75px] max-h-[calc(100vh-90px)] overflow-y-auto pr-1 animate-in fade-in duration-150">
			<div class="rounded-2xl border border-stone-200/80 bg-white p-4 shadow-2xs">
				<CatalogSidebar
					categories={categoryFacets}
					countries={countryFacets}
					{priceFacets}
					totalCount={data.catalog.length}
					{selectedCategory}
					{selectedCountry}
					{selectedSection}
					{minPrice}
					{maxPrice}
				/>
			</div>
		</aside>
	{/if}

	<!-- Main Catalog Column -->
	<div class="flex-1 min-w-0">
		<!-- Sticky Unified Catalog Toolbar (Mobile Filter button, Count, Active Chips, Sort, Pager, View Switcher) -->
		<div class="sticky top-[65px] z-30 -mx-4 flex flex-wrap items-center justify-between gap-y-2 gap-x-4 border-y border-stone-200/80 bg-[#F4F6F9]/95 px-4 py-2 backdrop-blur-xs shadow-2xs sm:-mx-6 sm:px-6 lg:-mx-2 lg:px-4 lg:rounded-xl lg:border">
			<!-- Left Side: Mobile Filter Button + Desktop Sidebar Toggle + Count + Active Filter Chips -->
			<div class="flex flex-wrap items-center gap-2 min-w-0">
				<!-- Mobile Filter Trigger (Hidden on Desktop) -->
				<button
					type="button"
					onclick={() => (isMobileFilterOpen = true)}
					class="inline-flex lg:hidden items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold text-stone-700 shadow-2xs transition hover:bg-stone-50"
				>
					<svg class="h-3.5 w-3.5 text-stone-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
						<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"></polygon>
					</svg>
					<span>Filters</span>
					{#if activeFilterCount > 0}
						<span class="flex h-4 w-4 items-center justify-center rounded-full bg-[#1976D2] text-[10px] font-bold text-white">
							{activeFilterCount}
						</span>
					{/if}
				</button>

				<!-- Desktop Sidebar Collapse Toggle -->
				<button
					type="button"
					onclick={() => (isSidebarVisible = !isSidebarVisible)}
					class="hidden lg:inline-flex items-center gap-1.5 rounded-lg border border-stone-300/80 bg-white px-2.5 py-1 text-xs font-semibold text-stone-700 shadow-2xs transition hover:bg-stone-50"
					title={isSidebarVisible ? 'Hide sidebar filters' : 'Show sidebar filters'}
				>
					<svg class="h-3.5 w-3.5 text-stone-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
						<rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
						<line x1="9" y1="3" x2="9" y2="21"></line>
					</svg>
					<span>{isSidebarVisible ? 'Hide Filters' : 'Show Filters'}</span>
				</button>

				<span class="text-xs font-semibold text-stone-600 shrink-0">
					{#if filteredListings.length === data.catalog.length}
						Showing {data.catalog.length} catalog items
					{:else}
						Filtered <span class="font-bold text-[#041E49]">{filteredListings.length}</span> of {data.catalog.length}
					{/if}
				</span>

				{#if hasActiveFilters}
					<span class="hidden text-stone-300 sm:inline">•</span>

					<div class="flex flex-wrap items-center gap-1.5">
						{#if selectedCountry !== 'ALL'}
							<button
								type="button"
								onclick={clearCountry}
								class="inline-flex items-center gap-1 rounded-md border border-[#CDE5FF] bg-white px-2 py-0.5 text-[11px] font-medium text-[#003355] transition hover:bg-blue-50 shadow-2xs"
								title="Remove country filter ({selectedCountry})"
							>
								<span>{selectedCountry}</span>
								<span class="font-bold text-stone-400 hover:text-stone-700">×</span>
							</button>
						{/if}

						{#if selectedSection !== 'ALL'}
							<button
								type="button"
								onclick={clearSection}
								class="inline-flex items-center gap-1 rounded-md border border-[#CDE5FF] bg-[#E8F2FF] px-2 py-0.5 text-[11px] font-medium text-[#003355] transition hover:bg-blue-100 shadow-2xs"
								title="Remove Section filter ({selectedSection})"
							>
								<span>Section: {selectedSection}</span>
								<span class="font-bold text-stone-500 hover:text-stone-800">×</span>
							</button>
						{/if}

						{#if selectedCategory !== 'ALL'}
							<button
								type="button"
								onclick={clearCategory}
								class="inline-flex items-center gap-1 rounded-md border border-[#CDE5FF] bg-white px-2 py-0.5 text-[11px] font-medium text-[#003355] transition hover:bg-blue-50 shadow-2xs"
								title="Remove department filter ({selectedCategory})"
							>
								<span>{selectedCategory}</span>
								<span class="font-bold text-stone-400 hover:text-stone-700">×</span>
							</button>
						{/if}

						{#if searchQuery.trim()}
							<button
								type="button"
								onclick={clearSearchQuery}
								class="inline-flex items-center gap-1 rounded-md border border-[#CDE5FF] bg-white px-2 py-0.5 text-[11px] font-medium text-[#003355] transition hover:bg-blue-50 shadow-2xs"
								title="Remove search query"
							>
								<span>"{searchQuery}"</span>
								<span class="font-bold text-stone-400 hover:text-stone-700">×</span>
							</button>
						{/if}

						{#if minPrice || maxPrice}
							<button
								type="button"
								onclick={clearPriceFilter}
								class="inline-flex items-center gap-1 rounded-md border border-[#CDE5FF] bg-white px-2 py-0.5 text-[11px] font-medium text-[#003355] transition hover:bg-blue-50 shadow-2xs"
								title="Remove price filter"
							>
								<span>
									{#if minPrice && maxPrice}
										Price: £{minPrice}–£{maxPrice}
									{:else if maxPrice}
										Price: ≤ £{maxPrice}
									{:else}
										Price: ≥ £{minPrice}
									{/if}
								</span>
								<span class="font-bold text-stone-400 hover:text-stone-700">×</span>
							</button>
						{/if}

						{#if selectedSet !== 'ALL'}
							<button
								type="button"
								onclick={() => (selectedSet = 'ALL')}
								class="inline-flex items-center gap-1 rounded-md border border-[#CDE5FF] bg-[#E8F2FF] px-2 py-0.5 text-[11px] font-medium text-[#003355] transition hover:bg-blue-100 shadow-2xs"
								title="Remove Set filter"
							>
								<span>Set: {selectedSet}</span>
								<span class="font-bold text-stone-500 hover:text-stone-800">×</span>
							</button>
						{/if}

						{#if selectedTheme !== 'ALL'}
							<button
								type="button"
								onclick={() => (selectedTheme = 'ALL')}
								class="inline-flex items-center gap-1 rounded-md border border-[#CDE5FF] bg-[#E8F2FF] px-2 py-0.5 text-[11px] font-medium text-[#003355] transition hover:bg-blue-100 shadow-2xs"
								title="Remove Theme filter"
							>
								<span>Theme: {selectedTheme}</span>
								<span class="font-bold text-stone-500 hover:text-stone-800">×</span>
							</button>
						{/if}

						<button
							type="button"
							onclick={resetFilters}
							class="text-[11px] font-semibold text-stone-500 hover:text-stone-800 hover:underline"
							title="Reset all filters"
						>
							Clear all
						</button>

						{#if hasDeepFilters}
							<span class="text-stone-300">•</span>
							<button
								type="button"
								onclick={() => (isAdvancedOpen = true)}
								class="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1976D2] hover:underline"
								title="Edit advanced filters"
							>
								<svg class="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
									<circle cx="11" cy="11" r="8"></circle>
									<line x1="21" y1="21" x2="16.65" y2="16.65"></line>
								</svg>
								<span>Edit</span>
							</button>
						{/if}
					</div>
				{/if}
			</div>

			<div class="flex items-center gap-2.5">
				<!-- Sort Dropdown Selector -->
				<div class="flex items-center gap-1.5 shrink-0">
					<label for="catalog-sort" class="text-xs font-semibold text-stone-500 hidden sm:inline">Sort:</label>
					<div class="relative">
						<select
							id="catalog-sort"
							value={sortBy}
							onchange={(e) => handleSortChange((e.currentTarget as HTMLSelectElement).value)}
							class="h-8 cursor-pointer appearance-none rounded-lg border border-stone-300/80 bg-white pl-2.5 pr-7 text-xs font-medium text-stone-800 shadow-2xs transition hover:bg-stone-50 hover:border-stone-400 focus:border-[#1976D2] focus:outline-hidden"
							aria-label="Sort catalog items"
							title="Sort items"
						>
							<option value="newest">Recently Listed</option>
							<option value="price-asc">Price: Low to High</option>
							<option value="price-desc">Price: High to Low</option>
							<option value="year-asc">Year: Oldest First</option>
							<option value="year-desc">Year: Newest First</option>
							<option value="section-asc">Section / Reign</option>
							<option value="title-asc">Title: A to Z</option>
						</select>
						<div class="pointer-events-none absolute inset-y-0 right-2 flex items-center text-stone-400">
							<svg class="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
								<polyline points="6 9 12 15 18 9"></polyline>
							</svg>
						</div>
					</div>
				</div>

				<!-- Compact Prev/Next Pager (Always easily accessible at the top) -->
				{#if filteredListings.length > itemsPerPage}
					<div class="flex items-center gap-2 text-xs">
						<span class="text-stone-500 hidden xl:inline">
							Showing {((currentPage - 1) * itemsPerPage) + 1}–{Math.min(currentPage * itemsPerPage, filteredListings.length)} of {filteredListings.length}
						</span>
						<div class="inline-flex rounded-lg border border-stone-300/80 bg-white p-0.5 shadow-2xs">
							<button
								type="button"
								onclick={() => changePage(currentPage - 1)}
								disabled={currentPage === 1}
								class="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-stone-700 transition hover:bg-stone-50 disabled:opacity-30 disabled:cursor-not-allowed"
								aria-label="Previous Page"
								title="Previous Page"
							>
								<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
									<polyline points="15 18 9 12 15 6"></polyline>
								</svg>
								<span class="hidden sm:inline">Prev</span>
							</button>
							<div class="my-1 w-[1px] bg-stone-200"></div>
							<button
								type="button"
								onclick={() => changePage(currentPage + 1)}
								disabled={currentPage === totalPages}
								class="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-stone-700 transition hover:bg-stone-50 disabled:opacity-30 disabled:cursor-not-allowed"
								aria-label="Next Page"
								title="Next Page"
							>
								<span class="hidden sm:inline">Next</span>
								<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
									<polyline points="9 18 15 12 9 6"></polyline>
								</svg>
							</button>
						</div>
					</div>
				{/if}

				<!-- View Switcher Segmented Control (Omnix Desktop Inspired) -->
				<div class="inline-flex rounded-lg border border-stone-300/80 bg-white p-0.5 shadow-2xs">
					<button
						type="button"
						onclick={() => (layoutMode = 'grid')}
						class="flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition {layoutMode === 'grid' ? 'bg-[#D8E6FD] text-[#041E49] shadow-2xs font-semibold' : 'text-stone-600 hover:text-stone-900'}"
						title="Catalog Gallery View"
						aria-label="Catalog Gallery View"
					>
						<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
							<rect x="3" y="3" width="7" height="7"></rect>
							<rect x="14" y="3" width="7" height="7"></rect>
							<rect x="14" y="14" width="7" height="7"></rect>
							<rect x="3" y="14" width="7" height="7"></rect>
						</svg>
						<span class="hidden sm:inline">Gallery</span>
					</button>
					<button
						type="button"
						onclick={() => (layoutMode = 'list')}
						class="flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition {layoutMode === 'list' ? 'bg-[#D8E6FD] text-[#041E49] shadow-2xs font-semibold' : 'text-stone-600 hover:text-stone-900'}"
						title="Card List View"
						aria-label="Card List View"
					>
						<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
							<line x1="8" y1="6" x2="21" y2="6"></line>
							<line x1="8" y1="12" x2="21" y2="12"></line>
							<line x1="8" y1="18" x2="21" y2="18"></line>
							<line x1="3" y1="6" x2="3.01" y2="6"></line>
							<line x1="3" y1="12" x2="3.01" y2="12"></line>
							<line x1="3" y1="18" x2="3.01" y2="18"></line>
						</svg>
						<span class="hidden sm:inline">List</span>
					</button>
				</div>
			</div>
		</div>

		<!-- Cards Grid or Empty State -->
		{#if filteredListings.length === 0}
			<div class="mt-6 rounded-2xl border border-stone-200/90 bg-white p-10 sm:p-14 text-center shadow-xs">
				<div class="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EBF2FD] text-[#1976D2]">
					<svg class="h-7 w-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
						<circle cx="11" cy="11" r="8"></circle>
						<line x1="21" y1="21" x2="16.65" y2="16.65"></line>
						<line x1="8" y1="11" x2="14" y2="11"></line>
					</svg>
				</div>

				<h2 class="mt-4 text-base font-bold text-stone-900">
					No matching collectibles found
				</h2>
				<p class="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-stone-500">
					We couldn't find any active catalog items matching your current filters. Try adjusting your search criteria or resetting them to view the full inventory.
				</p>

				<div class="mt-5 flex flex-wrap items-center justify-center gap-2">
					<button
						type="button"
						onclick={resetFilters}
						class="inline-flex items-center gap-1.5 rounded-lg bg-[#1976D2] px-4 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-[#1565C0]"
					>
						<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
							<polyline points="1 4 1 10 7 10"></polyline>
							<path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path>
						</svg>
						<span>Clear All Filters</span>
					</button>
					{#if hasDeepFilters}
						<button
							type="button"
							onclick={() => (isAdvancedOpen = true)}
							class="rounded-lg border border-stone-300 bg-white px-3.5 py-2 text-xs font-medium text-stone-700 shadow-2xs transition hover:bg-stone-50"
						>
							Modify Search Filters
						</button>
					{/if}
				</div>

				<div class="mx-auto mt-8 max-w-md rounded-xl border border-stone-100 bg-stone-50/70 p-4 text-left">
					<span class="text-[11px] font-semibold text-stone-700 uppercase tracking-wider">Search Tips for Collectors:</span>
					<ul class="mt-2 space-y-1.5 text-xs text-stone-600 list-disc list-inside">
						<li>Search by reference number (e.g. <em>KM#</em>, <em>Spink</em>, <em>Pick</em>, or <em>SG</em>)</li>
						<li>Try searching by ruler or denomination (e.g. <em>George VI</em>, <em>Crown</em>, <em>5 Cents</em>)</li>
						<li>Clear price or country constraints to view broader numismatic series</li>
					</ul>
				</div>
			</div>
		{:else if layoutMode === 'grid'}
			<!-- Omnix Desktop Catalog Gallery View (Adaptive ~120px Columns matching GridCells.Adaptive) -->
			<div
				class="mt-4 grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(120px,1fr))]"
			>
				{#each paginatedListings as entry (entry.id)}
					<ListingCard
						id={entry.id}
						slug={entry.slug}
						status={entry.status}
						targetChannel={entry.targetChannel}
						askingPrice={entry.askingPrice}
						currency={entry.currency}
						item={entry.item}
						viewMode="grid"
						onImageClick={openLightbox}
					/>
				{/each}
			</div>
		{:else}
			<!-- Omnix Desktop Card / List View -->
			<div class="mt-4 flex flex-col gap-3">
				{#each paginatedListings as entry (entry.id)}
					<ListingCard
						id={entry.id}
						slug={entry.slug}
						status={entry.status}
						targetChannel={entry.targetChannel}
						askingPrice={entry.askingPrice}
						currency={entry.currency}
						item={entry.item}
						viewMode="list"
						onImageClick={openLightbox}
					/>
				{/each}
			</div>
		{/if}

		<!-- Numbered Pagination Bar -->
		{#if filteredListings.length > itemsPerPage}
			<div class="mt-8 flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-stone-200/80 pt-4">
				<div class="flex items-center gap-2 text-xs text-stone-500">
					<span>
						Showing {((currentPage - 1) * itemsPerPage) + 1}–{Math.min(currentPage * itemsPerPage, filteredListings.length)} of {filteredListings.length} collectibles
					</span>
					<span>•</span>
					<label class="flex items-center gap-1.5">
						<span>Per page:</span>
						<select
							bind:value={itemsPerPage}
							onchange={() => (currentPage = 1)}
							class="rounded border border-stone-300 bg-white px-2 py-1 text-xs text-stone-700 shadow-2xs focus:border-[#1976D2] focus:outline-hidden"
						>
							<option value={12}>12</option>
							<option value={24}>24</option>
							<option value={48}>48</option>
							<option value={96}>96</option>
						</select>
					</label>
				</div>

				<nav class="flex items-center gap-1" aria-label="Catalog Pagination">
					<button
						type="button"
						onclick={() => changePage(currentPage - 1)}
						disabled={currentPage === 1}
						class="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 shadow-2xs transition hover:bg-stone-50 disabled:opacity-40 disabled:cursor-not-allowed"
						aria-label="Previous Page"
					>
						‹ Prev
					</button>

					{#each getVisiblePages(currentPage, totalPages) as p}
						{#if p === '...'}
							<span class="px-2 text-xs text-stone-400">…</span>
						{:else}
							<button
								type="button"
								onclick={() => changePage(Number(p))}
								class="min-w-[32px] rounded-lg border px-2.5 py-1 text-xs font-semibold transition {currentPage === p
									? 'border-[#1976D2] bg-[#1976D2] text-white shadow-2xs'
									: 'border-stone-300 bg-white text-stone-700 hover:bg-stone-50'}"
							>
								{p}
							</button>
						{/if}
					{/each}

					<button
						type="button"
						onclick={() => changePage(currentPage + 1)}
						disabled={currentPage === totalPages}
						class="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 shadow-2xs transition hover:bg-stone-50 disabled:opacity-40 disabled:cursor-not-allowed"
						aria-label="Next Page"
					>
						Next ›
					</button>
				</nav>
			</div>
		{/if}
	</div>
</div>

<CoinLightboxModal
	open={lightboxOpen}
	item={lightboxItem}
	askingPrice={lightboxPrice}
	currency={lightboxCurrency}
	status={lightboxStatus}
	slug={lightboxSlug}
	onClose={() => (lightboxOpen = false)}
/>
