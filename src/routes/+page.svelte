<!-- Copyright (C) 2026 Robert Scott -->
<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
	import { goto } from '$app/navigation';
	import ListingCard from '$lib/components/ListingCard.svelte';
	import CoinLightboxModal from '$lib/components/CoinLightboxModal.svelte';
	import AdvancedSearchModal from '$lib/components/AdvancedSearchModal.svelte';
	import CatalogSidebar from '$lib/components/CatalogSidebar.svelte';
	import CatalogToolbar from '$lib/components/CatalogToolbar.svelte';
	import Pagination from '$lib/components/Pagination.svelte';
	import type { ListingItemDetails } from '$lib/server/adapters/StoreAdapter';
	import { page } from '$app/state';
	import { advancedSearchModalOpen } from '$lib/stores/uiState';
	import {
		buildClearNarrowingFiltersUrl,
		buildEmptyStateResetUrl,
		resolveActiveCategoryFacet
	} from '$lib/utils/catalogFilters';
	import { getCountryFlagUrl } from '$lib/utils/countryFlags';

	let { data } = $props();

	// Reactive URL parameters directly derived from SvelteKit $page
	const selectedCategory = $derived((page.url.searchParams.get('category') || 'ALL').toUpperCase());
	const selectedCountry = $derived(page.url.searchParams.get('country') || 'ALL');
	const selectedSection = $derived(page.url.searchParams.get('section') || 'ALL');
	const selectedSet = $derived(page.url.searchParams.get('set') || 'ALL');
	const selectedTheme = $derived(page.url.searchParams.get('theme') || 'ALL');
	const viewParam = $derived(page.url.searchParams.get('view') || '');
	const searchQuery = $derived(page.url.searchParams.get('q') || '');
	const minPrice = $derived(page.url.searchParams.get('minPrice') || '');
	const maxPrice = $derived(page.url.searchParams.get('maxPrice') || '');
	const sortBy = $derived(page.url.searchParams.get('sort') || 'newest');

	let layoutMode: 'grid' | 'list' = $state('grid');
	let isMobileFilterOpen = $state(false);

	const activeView = $derived.by((): 'countries' | 'new-arrivals' | 'items' => {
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
	});

	function selectCountryFromIndex(countryName: string) {
		const params = new URLSearchParams(page.url.search);
		params.set('country', countryName);
		params.delete('section');
		params.delete('view');
		params.delete('page');
		const qs = params.toString();
		goto(qs ? `/?${qs}` : '/', { reset: false });
	}

	function selectNewArrivalsView() {
		const params = new URLSearchParams(page.url.search);
		params.set('view', 'new-arrivals');
		params.delete('country');
		params.delete('section');
		params.delete('page');
		const qs = params.toString();
		goto(qs ? `/?${qs}` : '/', { reset: false });
	}

	function selectBrowseByCountryView() {
		goto(buildClearNarrowingFiltersUrl(page.url.search), { reset: false });
	}

	function clearCategory() {
		const params = new URLSearchParams(page.url.search);
		params.delete('category');
		params.delete('page');
		const qs = params.toString();
		goto(qs ? `/?${qs}` : '/', { reset: false });
	}

	function clearCountry() {
		const params = new URLSearchParams(page.url.search);
		params.delete('country');
		params.delete('section');
		params.delete('page');
		const qs = params.toString();
		goto(qs ? `/?${qs}` : '/', { reset: false });
	}

	function clearSection() {
		const params = new URLSearchParams(page.url.search);
		params.delete('section');
		params.delete('page');
		const qs = params.toString();
		goto(qs ? `/?${qs}` : '/', { reset: false });
	}

	function clearSet() {
		const params = new URLSearchParams(page.url.search);
		params.delete('set');
		params.delete('page');
		const qs = params.toString();
		goto(qs ? `/?${qs}` : '/', { reset: false });
	}

	function clearTheme() {
		const params = new URLSearchParams(page.url.search);
		params.delete('theme');
		params.delete('page');
		const qs = params.toString();
		goto(qs ? `/?${qs}` : '/', { reset: false });
	}

	function clearSearchQuery() {
		const params = new URLSearchParams(page.url.search);
		params.delete('q');
		params.delete('page');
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
		params.delete('page');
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
		params.delete('page');
		const qs = params.toString();
		goto(qs ? `/?${qs}` : '/', { reset: false });
	}

	function clearPriceFilter() {
		const params = new URLSearchParams(page.url.search);
		params.delete('minPrice');
		params.delete('maxPrice');
		params.delete('page');
		const qs = params.toString();
		goto(qs ? `/?${qs}` : '/', { reset: false });
	}

	function resetEmptyStateFilters() {
		goto(buildEmptyStateResetUrl(page.url.search, categoryFacets), { reset: false });
	}

	function resetAllFilters() {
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
	const hasExtraFilters = $derived(
		selectedCategory !== 'ALL' ||
		Boolean(minPrice || maxPrice) ||
		selectedSet !== 'ALL' ||
		selectedTheme !== 'ALL' ||
		Boolean(searchQuery.trim())
	);

	// Advanced Search modal state (connected to store for header trigger)
	let isAdvancedOpen = $state(false);
	let brokenFlags = $state<Record<string, boolean>>({});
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

	function openLightbox(item: ListingItemDetails, askingPrice: number, currency: string, slug?: string, status: string = 'ACTIVE') {
		lightboxItem = item;
		lightboxPrice = askingPrice;
		lightboxCurrency = currency;
		lightboxSlug = slug;
		lightboxStatus = status;
		lightboxOpen = true;
	}

	// Server-computed facets and paginated page slice
	const categoryFacets = $derived(data.categoryFacets);
	const activeCategoryFacet = $derived(
		resolveActiveCategoryFacet(selectedCategory, categoryFacets)
	);
	const countryFacets = $derived(data.countryFacets);
	const priceFacets = $derived(data.priceFacets);
	const catalogOptions = $derived(data.catalogOptions);
	const totalCount = $derived(data.totalCount);
	const newArrivalsCount = $derived(data.newArrivalsCount);
	const totalFilteredCount = $derived(data.totalFilteredCount);
	const currentPage = $derived(data.currentPage);
	const itemsPerPage = $derived(data.itemsPerPage);
	const totalPages = $derived(data.totalPages);
	const paginatedListings = $derived(data.paginatedListings);

	function changePage(targetPage: number) {
		if (targetPage < 1 || targetPage > totalPages) return;
		const params = new URLSearchParams(page.url.search);
		if (targetPage > 1) {
			params.set('page', String(targetPage));
		} else {
			params.delete('page');
		}
		const qs = params.toString();
		goto(qs ? `/?${qs}` : '/', { reset: false });
		if (typeof window !== 'undefined') {
			window.scrollTo({ top: 0, behavior: 'smooth' });
		}
	}

	function handlePerPageChange(newPerPage: number) {
		const params = new URLSearchParams(page.url.search);
		if (newPerPage && newPerPage !== 12) {
			params.set('perPage', String(newPerPage));
		} else {
			params.delete('perPage');
		}
		params.delete('page');
		const qs = params.toString();
		goto(qs ? `/?${qs}` : '/', { reset: false });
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
		const params = new URLSearchParams(page.url.search);
		if (sec && sec !== 'ALL') params.set('section', sec);
		else params.delete('section');
		if (st && st !== 'ALL') params.set('set', st);
		else params.delete('set');
		if (thm && thm !== 'ALL') params.set('theme', thm);
		else params.delete('theme');
		if (minP) params.set('minPrice', minP);
		else params.delete('minPrice');
		if (maxP) params.set('maxPrice', maxP);
		else params.delete('maxPrice');
		params.delete('page');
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
				{totalCount}
				{newArrivalsCount}
				selectedView={activeView}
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
	<aside class="hidden lg:block lg:w-60 xl:w-64 shrink-0 sticky top-[73px] max-h-[calc(100vh-88px)] overflow-y-auto pr-1">
		<div class="rounded-2xl border border-stone-200/80 bg-white p-4 shadow-2xs">
			<CatalogSidebar
				categories={categoryFacets}
				countries={countryFacets}
				{priceFacets}
				{totalCount}
				{newArrivalsCount}
				selectedView={activeView}
				{selectedCategory}
				{selectedCountry}
				{selectedSection}
				{minPrice}
				{maxPrice}
			/>
		</div>
	</aside>

	<!-- Main Catalog Column -->
	<div class="flex-1 min-w-0">
		<!-- Pinned Catalog Header (Toolbar + Active Country / Section / Index Banner) -->
		<div class="sticky top-[108px] md:top-[61px] z-30 -mx-4 -mt-3 space-y-2.5 bg-store-container/95 px-4 pt-3 pb-3 backdrop-blur-xs sm:-mx-6 sm:px-6 lg:-mx-2 lg:px-2">
			<!-- Unified Catalog Toolbar -->
			<CatalogToolbar
				{activeView}
				{hasExtraFilters}
				{activeFilterCount}
				{selectedCategory}
				{searchQuery}
				{minPrice}
				{maxPrice}
				{selectedSet}
				{selectedTheme}
				{sortBy}
				{totalFilteredCount}
				{itemsPerPage}
				{currentPage}
				{totalPages}
				{layoutMode}
				onOpenMobileFilter={() => (isMobileFilterOpen = true)}
				onBackToCountryIndex={selectBrowseByCountryView}
				onClearCategory={clearCategory}
				onClearSearchQuery={clearSearchQuery}
				onClearPriceFilter={clearPriceFilter}
				onClearSet={clearSet}
				onClearTheme={clearTheme}
				onSortChange={handleSortChange}
				onPageChange={changePage}
				onLayoutModeChange={(mode) => (layoutMode = mode)}
			/>

			{#if activeView === 'countries'}
				<div class="flex items-center justify-between gap-3 rounded-2xl border border-stone-200/90 bg-white px-5 py-3.5 shadow-2xs">
					<h1 class="text-base font-bold text-store-header-text sm:text-lg">
						Country &amp; Territory Index
					</h1>
					<button
						type="button"
						onclick={selectNewArrivalsView}
						class="inline-flex items-center justify-center gap-2 rounded-xl bg-store-accent px-4 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-store-accent-dark shrink-0 cursor-pointer"
					>
						<span>New Arrivals ({newArrivalsCount})</span>
						<span>→</span>
					</button>
				</div>
			{:else if selectedCountry !== 'ALL'}
				{@const selectedCountryFlag = getCountryFlagUrl(selectedCountry)}
				<div class="flex items-center justify-between gap-3 rounded-2xl border border-stone-200/90 bg-white px-5 py-3.5 shadow-2xs">
					<div class="flex items-center gap-3 min-w-0">
						{#if selectedCountryFlag && !brokenFlags[selectedCountryFlag]}
							<img
								src={selectedCountryFlag}
								alt=""
								onerror={() => (brokenFlags[selectedCountryFlag] = true)}
								class="h-5 w-7 shrink-0 rounded-[2px] border border-stone-200/80 object-cover shadow-2xs"
							/>
						{/if}
						<h1 class="text-base font-bold text-store-header-text sm:text-lg truncate">
							{selectedCountry}
							{#if selectedSection !== 'ALL'}
								<span class="mx-1.5 font-normal text-stone-400">—</span>
								<span class="font-semibold text-stone-700">{selectedSection}</span>
							{/if}
						</h1>
					</div>
					<span class="inline-flex items-center rounded-full border border-store-chip-border bg-store-chip-bg px-3 py-0.5 text-xs font-semibold text-store-chip-text shrink-0">
						{totalFilteredCount} {totalFilteredCount === 1 ? 'item' : 'items'}
					</span>
				</div>
			{:else if activeView === 'new-arrivals'}
				<div class="flex items-center justify-between gap-3 rounded-2xl border border-stone-200/90 bg-white px-5 py-3.5 shadow-2xs">
					<h1 class="text-base font-bold text-store-header-text sm:text-lg">
						New Arrivals
					</h1>
					<span class="inline-flex items-center rounded-full border border-store-chip-border bg-store-chip-bg px-3 py-0.5 text-xs font-semibold text-store-chip-text shrink-0">
						{totalFilteredCount} {totalFilteredCount === 1 ? 'item' : 'items'}
					</span>
				</div>
			{/if}
		</div>

		<!-- Default Main View on First Load: Country & Territory Index Grid -->
		{#if activeView === 'countries'}
			<div class="mt-1">
				{#if countryFacets.length === 0}
					<div class="rounded-2xl border border-stone-200/90 bg-white p-10 text-center shadow-xs">
						<p class="text-sm font-medium text-stone-600">No countries or territories currently in stock.</p>
					</div>
				{:else}
					<div class="grid gap-3.5 [grid-template-columns:repeat(auto-fill,minmax(215px,1fr))]">
						{#each countryFacets as country (country.name)}
							<button
								type="button"
								onclick={() => selectCountryFromIndex(country.name)}
								class="group flex min-h-16 items-center justify-between gap-3 rounded-xl border border-stone-200/90 bg-white px-4 py-3 text-left shadow-2xs transition duration-150 hover:-translate-y-0.5 hover:border-store-accent/60 hover:bg-store-surface-tint hover:shadow-md cursor-pointer"
							>
								<div class="flex items-center gap-2.5 min-w-0">
									{#if country.flagUrl && !brokenFlags[country.flagUrl]}
										<img
											src={country.flagUrl}
											alt=""
											loading="lazy"
											onerror={() => {
												if (country.flagUrl) brokenFlags[country.flagUrl] = true;
											}}
											class="h-4.5 w-6 shrink-0 rounded-[2px] border border-stone-200/80 object-cover shadow-2xs"
										/>
									{:else}
										<span class="flex h-4.5 w-6 shrink-0 items-center justify-center rounded-[2px] border border-stone-200 bg-stone-100 text-[10px] text-stone-400">
											🌐
										</span>
									{/if}
									<span class="font-medium text-sm text-stone-700 group-hover:text-store-accent transition leading-snug">
										{country.name}
									</span>
								</div>
								<span class="inline-flex items-center rounded-full border border-stone-200/80 bg-stone-50 px-2.5 py-0.5 text-xs font-medium text-stone-600 group-hover:border-store-chip-border group-hover:bg-store-chip-bg group-hover:text-store-chip-text transition shrink-0">
									{country.count}
								</span>
							</button>
						{/each}
					</div>
				{/if}
			</div>
		{:else}
			{#if totalFilteredCount === 0}
			<div class="mt-6 rounded-2xl border border-stone-200/90 bg-white p-10 sm:p-14 text-center shadow-xs">
				<div class="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-store-chip-bg text-store-accent">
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
					{#if activeCategoryFacet}
						<button
							type="button"
							onclick={resetEmptyStateFilters}
							class="inline-flex items-center gap-1.5 rounded-lg bg-store-accent px-4 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-store-accent-dark cursor-pointer"
						>
							<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
								<polyline points="1 4 1 10 7 10"></polyline>
								<path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path>
							</svg>
							<span>Show All {activeCategoryFacet.label}</span>
						</button>
						<button
							type="button"
							onclick={resetAllFilters}
							class="rounded-lg border border-stone-300 bg-white px-3.5 py-2 text-xs font-medium text-stone-700 shadow-2xs transition hover:bg-stone-50 cursor-pointer"
						>
							Clear All Filters
						</button>
					{:else}
						<button
							type="button"
							onclick={resetAllFilters}
							class="inline-flex items-center gap-1.5 rounded-lg bg-store-accent px-4 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-store-accent-dark cursor-pointer"
						>
							<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
								<polyline points="1 4 1 10 7 10"></polyline>
								<path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path>
							</svg>
							<span>Clear All Filters</span>
						</button>
					{/if}
					{#if hasDeepFilters}
						<button
							type="button"
							onclick={() => (isAdvancedOpen = true)}
							class="rounded-lg border border-stone-300 bg-white px-3.5 py-2 text-xs font-medium text-stone-700 shadow-2xs transition hover:bg-stone-50 cursor-pointer"
						>
							Modify Search Filters
						</button>
					{/if}
				</div>

				<div class="mx-auto mt-8 max-w-md rounded-xl border border-stone-100 bg-stone-50/70 p-4 text-left">
					<span class="text-[11px] font-semibold text-stone-700 uppercase tracking-wider">Search Tips:</span>
					<ul class="mt-2 space-y-1.5 text-xs text-stone-600 list-disc list-inside">
						<li>Search by reference number (e.g. <em>KM#</em>, <em>Spink</em>, <em>Pick</em>, or <em>SG</em>)</li>
						<li>Try searching by ruler or denomination (e.g. <em>George VI</em>, <em>Crown</em>, <em>5 Cents</em>)</li>
						<li>Clear price or country constraints to view broader numismatic series</li>
					</ul>
				</div>
			</div>
		{:else if layoutMode === 'grid'}
			<!-- Omnix Desktop Catalog Gallery View -->
			<div
				class="mt-1 grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(185px,1fr))]"
			>
				{#each paginatedListings as entry (entry.id)}
					<ListingCard
						id={entry.id}
						inventoryItemId={entry.inventoryItemId}
						sku={entry.sku || entry.item.sku}
						slug={entry.slug}
						status={entry.status}
						targetChannel={entry.targetChannel}
						askingPrice={entry.askingPrice}
						currency={entry.currency}
						item={entry.item}
						viewMode="grid"
						fromView={activeView}
						showCountry={selectedCountry === 'ALL'}
						onImageClick={openLightbox}
					/>
				{/each}
			</div>
		{:else}
			<!-- Omnix Desktop Card / List View -->
			<div class="mt-1 flex flex-col gap-3">
				{#each paginatedListings as entry (entry.id)}
					<ListingCard
						id={entry.id}
						inventoryItemId={entry.inventoryItemId}
						sku={entry.sku || entry.item.sku}
						slug={entry.slug}
						status={entry.status}
						targetChannel={entry.targetChannel}
						askingPrice={entry.askingPrice}
						currency={entry.currency}
						item={entry.item}
						viewMode="list"
						fromView={activeView}
						showCountry={selectedCountry === 'ALL'}
						onImageClick={openLightbox}
					/>
				{/each}
			</div>
			{/if}
		{/if}

		<!-- Numbered Pagination Bar -->
		{#if activeView !== 'countries' && (totalFilteredCount > itemsPerPage || totalFilteredCount > 12)}
			<div class="mt-8">
				<Pagination
					{currentPage}
					{totalPages}
					{totalFilteredCount}
					{itemsPerPage}
					onPageChange={changePage}
					onPerPageChange={handlePerPageChange}
				/>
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
