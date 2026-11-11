<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { groupSectionsByType } from '$lib/utils/numismatic';

	export interface SectionFacet {
		name: string;
		count: number;
	}

	export interface CountryFacet {
		name: string;
		count: number;
		flagUrl?: string | null;
		sections: SectionFacet[];
	}

	export interface CategoryFacet {
		code: string;
		label: string;
		count: number;
	}

	export interface PriceFacet {
		label: string;
		min: string;
		max: string;
		count: number;
	}

	interface Props {
		categories?: CategoryFacet[];
		countries?: CountryFacet[];
		priceFacets?: PriceFacet[];
		totalCount?: number;
		newArrivalsCount?: number;
		selectedView?: 'countries' | 'new-arrivals' | 'items';
		selectedCategory: string;
		selectedCountry: string;
		selectedSection: string;
		minPrice: string;
		maxPrice: string;
		onCloseDrawer?: () => void;
	}

	let {
		categories = [],
		countries = [],
		priceFacets = [],
		totalCount = 0,
		newArrivalsCount = 0,
		selectedView = 'countries',
		selectedCategory,
		selectedCountry,
		selectedSection,
		minPrice,
		maxPrice,
		onCloseDrawer
	}: Props = $props();

	// Section group collapse states
	let isPriceOpen = $state(true);
	let isDeptOpen = $state(true);
	let isCountriesOpen = $state(true);

	// Tracks user expansion toggles (overrides default state where selected country is open)
	let expandedOverrides = $state<Record<string, boolean>>({});

	function isCountryExpanded(countryName: string): boolean {
		if (countryName in expandedOverrides) {
			return expandedOverrides[countryName];
		}
		return countryName === selectedCountry;
	}

	function handleCountryRowClick(countryName: string, hasSections: boolean) {
		if (selectedCountry === countryName && hasSections) {
			// Clicking on the already-selected country toggles section visibility
			expandedOverrides[countryName] = !isCountryExpanded(countryName);
		} else {
			if (hasSections) {
				expandedOverrides[countryName] = true;
			}
			updateUrlParams({ country: countryName, section: null, view: null });
		}
	}

	// Custom price input state
	let customMin = $state('');
	let customMax = $state('');

	$effect(() => {
		customMin = minPrice;
		customMax = maxPrice;
	});

	function updateUrlParams(updates: Record<string, string | null>) {
		const params = new URLSearchParams(page.url.search);
		for (const [key, value] of Object.entries(updates)) {
			if (value === null || value === '' || value === 'ALL') {
				params.delete(key);
			} else {
				params.set(key, value);
			}
		}
		params.delete('page');
		const qs = params.toString();
		goto(qs ? `/?${qs}` : '/', { reset: false });
		if (onCloseDrawer) onCloseDrawer();
	}

	function handleSelectCategory(catCode: string) {
		updateUrlParams({ category: catCode });
	}

	function handleSelectSection(countryName: string, sectionName: string) {
		updateUrlParams({ country: countryName, section: sectionName, view: null });
	}

	function handleSelectPricePreset(min: string, max: string) {
		if (minPrice === min && maxPrice === max) {
			// Toggle off if already selected
			updateUrlParams({ minPrice: null, maxPrice: null });
		} else {
			updateUrlParams({ minPrice: min || null, maxPrice: max || null });
		}
	}

	function handleApplyCustomPrice(e: SubmitEvent) {
		e.preventDefault();
		updateUrlParams({
			minPrice: customMin.trim() || null,
			maxPrice: customMax.trim() || null
		});
	}

	function handleResetAll() {
		goto('/', { reset: false });
		if (onCloseDrawer) onCloseDrawer();
	}

	const hasAnyFilter = $derived(
		selectedCategory !== 'ALL' ||
		selectedCountry !== 'ALL' ||
		selectedSection !== 'ALL' ||
		minPrice !== '' ||
		maxPrice !== ''
	);
</script>

<div class="flex flex-col gap-4 text-xs text-stone-800">
	<!-- Top Bar / Header in Drawer Mode -->
	{#if onCloseDrawer}
		<div class="flex items-center justify-between border-b border-stone-200 pb-3">
			<div class="flex items-center gap-2">
				<svg class="h-4 w-4 text-store-accent" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
					<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"></polygon>
				</svg>
				<span class="font-bold text-sm text-stone-900">Catalog Filters</span>
			</div>
			<button
				type="button"
				onclick={onCloseDrawer}
				class="rounded-lg p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
				aria-label="Close filters drawer"
			>
				<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
					<line x1="18" y1="6" x2="6" y2="18"></line>
					<line x1="6" y1="6" x2="18" y2="18"></line>
				</svg>
			</button>
		</div>
	{/if}

	<!-- Clear All Filters Link (if filters are active) -->
	{#if hasAnyFilter}
		<div class="flex items-center justify-between rounded-lg border border-store-chip-border bg-store-chip-bg px-3 py-2 text-xs">
			<span class="font-medium text-store-chip-text">Filters active</span>
			<button
				type="button"
				onclick={handleResetAll}
				class="font-semibold text-store-accent hover:underline"
			>
				Reset All
			</button>
		</div>
	{/if}

	<!-- 1. Price & Budget Filter (Prominently placed at the TOP) -->
	<div class="border-b border-stone-100 pb-4">
		<div class="flex items-center justify-between py-1">
			<button
				type="button"
				onclick={() => (isPriceOpen = !isPriceOpen)}
				class="flex flex-1 items-center justify-between text-left py-0.5 group cursor-pointer"
			>
				<span class="font-bold uppercase tracking-wider text-[11px] text-store-header-text/80 group-hover:text-store-header-text">
					Price &amp; Budget
				</span>
				<svg class="h-3.5 w-3.5 text-stone-400 group-hover:text-stone-700 transition-transform duration-150 mr-1 {isPriceOpen ? 'rotate-180' : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
					<polyline points="6 9 12 15 18 9"></polyline>
				</svg>
			</button>
			{#if minPrice || maxPrice}
				<button
					type="button"
					onclick={() => updateUrlParams({ minPrice: null, maxPrice: null })}
					class="text-[10px] font-medium text-store-accent hover:underline"
				>
					Clear
				</button>
			{/if}
		</div>

		{#if isPriceOpen}
			<div class="mt-2 space-y-1 animate-in fade-in duration-100">
				<!-- Quick Presets with Item Counts -->
				{#each priceFacets as pf}
					{@const isPresetActive = minPrice === pf.min && maxPrice === pf.max}
					<button
						type="button"
						onclick={() => handleSelectPricePreset(pf.min, pf.max)}
						class="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left transition {isPresetActive
							? 'bg-store-accent font-semibold text-white shadow-2xs'
							: 'text-stone-700 hover:bg-stone-100'}"
					>
						<span>{pf.label}</span>
						<span class="text-[11px] {isPresetActive ? 'text-white/80' : 'text-stone-400'}">({pf.count})</span>
					</button>
				{/each}

				<!-- Custom Min / Max Inputs -->
				<form onsubmit={handleApplyCustomPrice} class="mt-2.5 flex items-center gap-1.5 pt-1">
					<div class="relative flex-1">
						<span class="pointer-events-none absolute inset-y-0 left-2 flex items-center text-[10px] text-stone-400">£</span>
						<input
							type="number"
							step="any"
							min="0"
							placeholder="Min"
							bind:value={customMin}
							class="h-7 w-full rounded border border-stone-300 bg-white pl-4.5 pr-1 text-[11px] text-stone-900 placeholder:text-stone-400 focus:border-store-accent focus:outline-hidden"
							aria-label="Minimum price in pounds"
						/>
					</div>
					<span class="text-stone-400 text-[10px]">to</span>
					<div class="relative flex-1">
						<span class="pointer-events-none absolute inset-y-0 left-2 flex items-center text-[10px] text-stone-400">£</span>
						<input
							type="number"
							step="any"
							min="0"
							placeholder="Max"
							bind:value={customMax}
							class="h-7 w-full rounded border border-stone-300 bg-white pl-4.5 pr-1 text-[11px] text-stone-900 placeholder:text-stone-400 focus:border-store-accent focus:outline-hidden"
							aria-label="Maximum price in pounds"
						/>
					</div>
					<button
						type="submit"
						class="h-7 rounded bg-store-accent px-2.5 text-[11px] font-semibold text-white hover:bg-store-accent-dark shadow-2xs transition"
					>
						Go
					</button>
				</form>
			</div>
		{/if}
	</div>

	<!-- 2. Departments / Categories (Shown if more than 1 category exists) -->
	{#if categories.length > 1}
		<div class="border-b border-stone-100 pb-4">
			<button
				type="button"
				onclick={() => (isDeptOpen = !isDeptOpen)}
				class="flex w-full items-center justify-between py-1 text-left"
			>
				<span class="font-bold uppercase tracking-wider text-[11px] text-store-header-text/80">
					Department
				</span>
				<svg class="h-3.5 w-3.5 text-stone-400 transition-transform duration-150 {isDeptOpen ? 'rotate-180' : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
					<polyline points="6 9 12 15 18 9"></polyline>
				</svg>
			</button>

			{#if isDeptOpen}
				<div class="mt-2 space-y-0.5 animate-in fade-in duration-100">
					<button
						type="button"
						onclick={() => handleSelectCategory('ALL')}
						class="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left transition {selectedCategory === 'ALL'
							? 'bg-store-header-text font-semibold text-white shadow-2xs'
							: 'text-stone-700 hover:bg-store-surface-tint'}"
					>
						<span>All Collectibles</span>
						<span class="text-[11px] {selectedCategory === 'ALL' ? 'text-white/80' : 'text-stone-400'}">{totalCount}</span>
					</button>

					{#each categories as cat}
						<button
							type="button"
							onclick={() => handleSelectCategory(cat.code)}
							class="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left transition {selectedCategory === cat.code
								? 'bg-store-accent font-semibold text-white shadow-2xs'
								: 'text-stone-700 hover:bg-store-surface-tint'}"
						>
							<span>{cat.label}</span>
							<span class="text-[11px] {selectedCategory === cat.code ? 'text-white/80' : 'text-stone-400'}">{cat.count}</span>
						</button>
					{/each}
				</div>
			{/if}
		</div>
	{/if}

	<!-- 3. Countries & Hierarchical Sections (Alphabetical A to Z) -->
	<div>
		<div class="flex items-center justify-between py-1">
			<button
				type="button"
				onclick={() => (isCountriesOpen = !isCountriesOpen)}
				class="flex flex-1 items-center justify-between text-left py-0.5 group cursor-pointer"
			>
				<span class="font-bold uppercase tracking-wider text-[11px] text-store-header-text/80 group-hover:text-store-header-text">
					Country &amp; Section
				</span>
				<svg class="h-3.5 w-3.5 text-stone-400 group-hover:text-stone-700 transition-transform duration-150 mr-1 {isCountriesOpen ? 'rotate-180' : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
					<polyline points="6 9 12 15 18 9"></polyline>
				</svg>
			</button>
			{#if selectedCountry !== 'ALL'}
				<button
					type="button"
					onclick={() => updateUrlParams({ country: null, section: null })}
					class="text-[10px] font-medium text-store-accent hover:underline"
				>
					Clear
				</button>
			{/if}
		</div>

		{#if isCountriesOpen}
			<div class="mt-2 space-y-0.5 animate-in fade-in duration-100">
				<!-- Browse by Country (Default main view: Country & Territory Index Grid) -->
				<button
					type="button"
					onclick={() => updateUrlParams({ country: null, section: null, view: null, q: null, minPrice: null, maxPrice: null })}
					class="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left transition {selectedCountry === 'ALL' && selectedView === 'countries'
						? 'bg-store-header-text font-semibold text-white shadow-2xs'
						: 'text-stone-700 hover:bg-store-surface-tint'}"
				>
					<span>Browse by Country</span>
					<span class="text-[11px] {selectedCountry === 'ALL' && selectedView === 'countries' ? 'text-white/80' : 'text-stone-400'}">({countries.length})</span>
				</button>

				<!-- New Arrivals (Latest 48 items with images) -->
				<button
					type="button"
					onclick={() => updateUrlParams({ view: 'new-arrivals', country: null, section: null })}
					class="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left transition {selectedCountry === 'ALL' && selectedView === 'new-arrivals'
						? 'bg-store-accent font-semibold text-white shadow-2xs'
						: 'text-stone-700 hover:bg-store-surface-tint'}"
				>
					<span>New Arrivals</span>
					<span class="text-[11px] {selectedCountry === 'ALL' && selectedView === 'new-arrivals' ? 'text-white/80' : 'text-stone-400'}">({newArrivalsCount})</span>
				</button>

				<div class="my-1.5 border-t border-stone-100"></div>

				<!-- Alphabetical Country Items with Click-to-Toggle Sections -->
				{#each countries as c}
					{@const isSelected = selectedCountry === c.name}
					{@const hasSections = c.sections && c.sections.length > 0}
					{@const isExpanded = isCountryExpanded(c.name)}

					<div class="rounded-md transition {isSelected ? 'bg-store-chip-bg/80 border border-store-chip-border' : 'hover:bg-stone-100/70'}">
						<!-- Clicking the country row toggles section visibility -->
						<button
							type="button"
							onclick={() => handleCountryRowClick(c.name, hasSections)}
							class="flex w-full items-center justify-between px-2.5 py-1.5 text-left transition cursor-pointer group"
							aria-expanded={isExpanded}
							aria-label="{c.name} ({c.count} items), toggle sections"
						>
							<div class="flex items-center gap-1.5 min-w-0">
								<span class="truncate {isSelected ? 'font-bold text-store-chip-text' : 'text-stone-700 group-hover:text-stone-900'}">{c.name}</span>
								<span class="text-[10px] text-stone-400 font-normal shrink-0">({c.count})</span>
							</div>

							{#if hasSections}
								<svg class="h-3 w-3 text-stone-400 group-hover:text-stone-700 transition-transform duration-150 {isExpanded ? 'rotate-90' : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
									<polyline points="9 18 15 12 9 6"></polyline>
								</svg>
							{/if}
						</button>

						<!-- Nested Sections Accordion (Sorted by type, then chronologically by monarch / era) -->
						{#if hasSections && isExpanded}
							{@const groupedSections = groupSectionsByType(c.sections)}
							<div class="ml-3 border-l-2 border-store-chip-border pl-2 pb-1.5 pt-0.5 space-y-0.5 animate-in fade-in duration-100">
								<!-- All Sections in this Country -->
								<button
									type="button"
									onclick={() => handleSelectSection(c.name, 'ALL')}
									class="flex w-full items-center justify-between rounded px-2 py-1 text-left text-[11px] transition {isSelected && selectedSection === 'ALL'
										? 'bg-store-accent font-semibold text-white shadow-2xs'
										: 'text-stone-600 hover:bg-stone-200/50 hover:text-stone-900'}"
								>
									<span>All {c.name}</span>
									<span class="text-[10px] {isSelected && selectedSection === 'ALL' ? 'text-white/80' : 'text-stone-400'}">({c.count})</span>
								</button>

								{#each groupedSections as group}
									{#if groupedSections.length > 1}
										<div class="pt-2 pb-0.5 px-2">
											<span class="text-[9px] font-bold uppercase tracking-wider text-stone-400">
												{group.label}
											</span>
										</div>
									{/if}

									{#each group.items as sec}
										{@const isSecActive = isSelected && selectedSection === sec.name}
										<button
											type="button"
											onclick={() => handleSelectSection(c.name, sec.name)}
											class="flex w-full items-center justify-between rounded px-2 py-1 text-left text-[11px] transition {isSecActive
												? 'bg-store-accent font-semibold text-white shadow-2xs'
												: 'text-stone-600 hover:bg-stone-200/50 hover:text-stone-900'}"
										>
											<span class="truncate">{sec.name}</span>
											<span class="text-[10px] {isSecActive ? 'text-white/80' : 'text-stone-400'}">{sec.count}</span>
										</button>
									{/each}
								{/each}
							</div>
						{/if}
					</div>
				{/each}
			</div>
		{/if}
	</div>
</div>
