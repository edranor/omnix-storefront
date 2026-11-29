<!-- Copyright (C) 2026 Robert Scott -->
<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
	interface Props {
		activeView: 'countries' | 'new-arrivals' | 'items';
		hasExtraFilters: boolean;
		activeFilterCount: number;
		selectedCategory: string;
		searchQuery: string;
		minPrice: string;
		maxPrice: string;
		selectedSet: string;
		selectedTheme: string;
		sortBy: string;
		totalFilteredCount: number;
		itemsPerPage: number;
		currentPage: number;
		totalPages: number;
		layoutMode: 'grid' | 'list';
		onOpenMobileFilter: () => void;
		onBackToCountryIndex: () => void;
		onClearCategory: () => void;
		onClearSearchQuery: () => void;
		onClearPriceFilter: () => void;
		onClearSet: () => void;
		onClearTheme: () => void;
		onSortChange: (sort: string) => void;
		onPageChange: (page: number) => void;
		onLayoutModeChange: (mode: 'grid' | 'list') => void;
	}

	let {
		activeView,
		hasExtraFilters,
		activeFilterCount,
		selectedCategory,
		searchQuery,
		minPrice,
		maxPrice,
		selectedSet,
		selectedTheme,
		sortBy,
		totalFilteredCount,
		itemsPerPage,
		currentPage,
		totalPages,
		layoutMode,
		onOpenMobileFilter,
		onBackToCountryIndex,
		onClearCategory,
		onClearSearchQuery,
		onClearPriceFilter,
		onClearSet,
		onClearTheme,
		onSortChange,
		onPageChange,
		onLayoutModeChange
	}: Props = $props();
</script>

<div class="flex flex-wrap items-center justify-between gap-y-2 gap-x-4 rounded-xl border border-stone-200/80 bg-white/90 px-3.5 py-2 shadow-2xs {activeView === 'countries' && !hasExtraFilters ? 'lg:hidden' : ''}">
	<!-- Left Side: Mobile Filter Button + Back Button + Active Filter Chips -->
	<div class="flex flex-wrap items-center gap-2 min-w-0">
		<!-- Mobile Filter Trigger (Hidden on Desktop) -->
		<button
			type="button"
			onclick={onOpenMobileFilter}
			class="inline-flex lg:hidden items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold text-stone-700 shadow-2xs transition hover:bg-stone-50 cursor-pointer"
		>
			<svg class="h-3.5 w-3.5 text-stone-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
				<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"></polygon>
			</svg>
			<span>Filters</span>
			{#if activeFilterCount > 0}
				<span class="flex h-4 w-4 items-center justify-center rounded-full bg-store-accent text-[10px] font-bold text-white">
					{activeFilterCount}
				</span>
			{/if}
		</button>

		{#if activeView !== 'countries'}
			<button
				type="button"
				onclick={onBackToCountryIndex}
				class="inline-flex items-center gap-1.5 rounded-lg border border-stone-300/80 bg-white px-2.5 py-1 text-xs font-semibold text-stone-700 shadow-2xs transition hover:bg-stone-50 hover:text-store-accent cursor-pointer"
			>
				<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
					<line x1="19" y1="12" x2="5" y2="12"></line>
					<polyline points="12 19 5 12 12 5"></polyline>
				</svg>
				<span>Back to Country Index</span>
			</button>
		{/if}

		{#if hasExtraFilters}
			<div class="flex flex-wrap items-center gap-1.5">
				{#if selectedCategory !== 'ALL'}
					<button
						type="button"
						onclick={onClearCategory}
						class="inline-flex items-center gap-1 rounded-md border border-store-chip-border bg-white px-2 py-0.5 text-[11px] font-medium text-store-chip-text transition hover:bg-store-surface-tint shadow-2xs cursor-pointer"
						title="Remove department filter ({selectedCategory})"
					>
						<span>{selectedCategory}</span>
						<span class="font-bold text-stone-400 hover:text-stone-700">×</span>
					</button>
				{/if}

				{#if searchQuery.trim()}
					<button
						type="button"
						onclick={onClearSearchQuery}
						class="inline-flex items-center gap-1 rounded-md border border-store-chip-border bg-white px-2 py-0.5 text-[11px] font-medium text-store-chip-text transition hover:bg-store-surface-tint shadow-2xs cursor-pointer"
						title="Remove search query"
					>
						<span>"{searchQuery}"</span>
						<span class="font-bold text-stone-400 hover:text-stone-700">×</span>
					</button>
				{/if}

				{#if minPrice || maxPrice}
					<button
						type="button"
						onclick={onClearPriceFilter}
						class="inline-flex items-center gap-1 rounded-md border border-store-chip-border bg-white px-2 py-0.5 text-[11px] font-medium text-store-chip-text transition hover:bg-store-surface-tint shadow-2xs cursor-pointer"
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
						onclick={onClearSet}
						class="inline-flex items-center gap-1 rounded-md border border-store-chip-border bg-store-chip-bg px-2 py-0.5 text-[11px] font-medium text-store-chip-text transition hover:opacity-80 shadow-2xs cursor-pointer"
						title="Remove Set filter"
					>
						<span>Set: {selectedSet}</span>
						<span class="font-bold text-stone-500 hover:text-stone-800">×</span>
					</button>
				{/if}

				{#if selectedTheme !== 'ALL'}
					<button
						type="button"
						onclick={onClearTheme}
						class="inline-flex items-center gap-1 rounded-md border border-store-chip-border bg-store-chip-bg px-2 py-0.5 text-[11px] font-medium text-store-chip-text transition hover:opacity-80 shadow-2xs cursor-pointer"
						title="Remove Theme filter"
					>
						<span>Theme: {selectedTheme}</span>
						<span class="font-bold text-stone-500 hover:text-stone-800">×</span>
					</button>
				{/if}
			</div>
		{/if}
	</div>

	<div class="flex items-center gap-2.5">
		{#if activeView !== 'countries'}
			<!-- Sort Dropdown Selector -->
			<div class="flex items-center gap-1.5 shrink-0">
				<label for="catalog-sort" class="text-xs font-semibold text-stone-500 hidden sm:inline">Sort:</label>
				<div class="relative">
					<select
						id="catalog-sort"
						value={sortBy}
						onchange={(e) => onSortChange((e.currentTarget as HTMLSelectElement).value)}
						class="h-8 cursor-pointer appearance-none rounded-lg border border-stone-300/80 bg-white pl-2.5 pr-7 text-xs font-medium text-stone-800 shadow-2xs transition hover:bg-stone-50 hover:border-stone-400 focus:border-store-accent focus:outline-hidden"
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

			<!-- Compact Prev/Next Pager -->
			{#if totalFilteredCount > itemsPerPage}
				<div class="inline-flex rounded-lg border border-stone-300/80 bg-white p-0.5 shadow-2xs text-xs">
					<button
						type="button"
						onclick={() => onPageChange(currentPage - 1)}
						disabled={currentPage === 1}
						class="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-stone-700 transition hover:bg-stone-50 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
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
						onclick={() => onPageChange(currentPage + 1)}
						disabled={currentPage === totalPages}
						class="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-stone-700 transition hover:bg-stone-50 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
						aria-label="Next Page"
						title="Next Page"
					>
						<span class="hidden sm:inline">Next</span>
						<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
							<polyline points="9 18 15 12 9 6"></polyline>
						</svg>
					</button>
				</div>
			{/if}

			<!-- View Switcher Segmented Control (Omnix Desktop Inspired) -->
			<div class="inline-flex rounded-lg border border-stone-300/80 bg-white p-0.5 shadow-2xs">
				<button
					type="button"
					onclick={() => onLayoutModeChange('grid')}
					class="flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition cursor-pointer {layoutMode === 'grid' ? 'bg-store-chip-bg text-store-header-text shadow-2xs font-semibold' : 'text-stone-600 hover:text-stone-900'}"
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
					onclick={() => onLayoutModeChange('list')}
					class="flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition cursor-pointer {layoutMode === 'list' ? 'bg-store-chip-bg text-store-header-text shadow-2xs font-semibold' : 'text-stone-600 hover:text-stone-900'}"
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
		{/if}
	</div>
</div>
