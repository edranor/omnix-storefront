<script lang="ts">
	import type { CategorySummary } from '../../routes/+layout.server';

	interface CatalogOptions {
		countries: string[];
		sections: string[];
		sets: string[];
		themes: string[];
	}

	interface Props {
		selectedCategory: string;
		selectedCountry: string;
		selectedSection: string;
		selectedSet: string;
		selectedTheme: string;
		searchQuery: string;
		catalogOptions: CatalogOptions;
		categories?: CategorySummary[];
		onCategoryChange: (cat: string) => void;
		onCountryChange: (c: string) => void;
		onSectionChange: (sec: string) => void;
		onSetChange: (set: string) => void;
		onThemeChange: (theme: string) => void;
		onSearchChange: (q: string) => void;
		onReset: () => void;
	}

	let {
		selectedCategory,
		selectedCountry,
		selectedSection,
		selectedSet,
		selectedTheme,
		searchQuery,
		catalogOptions,
		categories = [],
		onCategoryChange,
		onCountryChange,
		onSectionChange,
		onSetChange,
		onThemeChange,
		onSearchChange,
		onReset
	}: Props = $props();

	// Fallback to basic categories if none supplied dynamically
	const resolvedCategories = $derived(
		categories.length > 0
			? categories
			: [
					{ id: 'ALL', label: 'All Items', count: 0 },
					{ id: 'COINS', label: 'Coins', count: 0 },
					{ id: 'BANKNOTES', label: 'Banknotes', count: 0 },
					{ id: 'STAMPS', label: 'Stamps', count: 0 }
				]
	);

	let isExpanded = $state(false);

	const activeFilterCount = $derived(
		(selectedCountry !== 'ALL' ? 1 : 0) +
		(selectedSection !== 'ALL' ? 1 : 0) +
		(selectedSet !== 'ALL' ? 1 : 0) +
		(selectedTheme !== 'ALL' ? 1 : 0) +
		(searchQuery.trim().length > 0 ? 1 : 0)
	);
</script>

<div class="rounded-2xl border border-stone-200/90 bg-white p-3.5 shadow-2xs transition-all">
	<!-- Collapsed Single-Line Bar: Active Filter Chips & Expander on Left, Available Only & Toggle on Right -->
	<div class="flex flex-wrap items-center justify-between gap-3 text-xs">
		<div class="flex flex-wrap items-center gap-2">
			<span class="text-[11px] font-medium text-stone-500">Active:</span>
			{#if activeFilterCount === 0 && selectedCategory === 'ALL'}
				<span class="text-[11px] text-stone-600">All</span>
			{:else}
				{#if selectedCategory !== 'ALL'}
					<button
						type="button"
						onclick={() => onCategoryChange('ALL')}
						class="inline-flex items-center gap-1 rounded-md border border-[#CCE8E4] bg-[#EAF8F6] px-2 py-0.5 text-[11px] font-medium text-[#003730] transition hover:bg-emerald-100"
						title="Clear Department filter"
					>
						<span>Department: {selectedCategory}</span>
						<span class="font-bold">×</span>
					</button>
				{/if}
				{#if selectedCountry !== 'ALL'}
					<button
						type="button"
						onclick={() => onCountryChange('ALL')}
						class="inline-flex items-center gap-1 rounded-md border border-[#CDE5FF] bg-[#E8F2FF] px-2 py-0.5 text-[11px] font-medium text-[#003355] transition hover:bg-blue-100"
						title="Clear Country filter"
					>
						<span>Country: {selectedCountry}</span>
						<span class="font-bold">×</span>
					</button>
				{/if}
				{#if selectedSection !== 'ALL'}
					<button
						type="button"
						onclick={() => onSectionChange('ALL')}
						class="inline-flex items-center gap-1 rounded-md border border-[#CDE5FF] bg-[#E8F2FF] px-2 py-0.5 text-[11px] font-medium text-[#003355] transition hover:bg-blue-100"
						title="Clear Section filter"
					>
						<span>Section: {selectedSection}</span>
						<span class="font-bold">×</span>
					</button>
				{/if}
				{#if selectedSet !== 'ALL'}
					<button
						type="button"
						onclick={() => onSetChange('ALL')}
						class="inline-flex items-center gap-1 rounded-md border border-[#CDE5FF] bg-[#E8F2FF] px-2 py-0.5 text-[11px] font-medium text-[#003355] transition hover:bg-blue-100"
						title="Clear Set filter"
					>
						<span>Set: {selectedSet}</span>
						<span class="font-bold">×</span>
					</button>
				{/if}
				{#if selectedTheme !== 'ALL'}
					<button
						type="button"
						onclick={() => onThemeChange('ALL')}
						class="inline-flex items-center gap-1 rounded-md border border-[#CDE5FF] bg-[#E8F2FF] px-2 py-0.5 text-[11px] font-medium text-[#003355] transition hover:bg-blue-100"
						title="Clear Theme filter"
					>
						<span>Theme: {selectedTheme}</span>
						<span class="font-bold">×</span>
					</button>
				{/if}
				{#if searchQuery.trim().length > 0}
					<button
						type="button"
						onclick={() => onSearchChange('')}
						class="inline-flex items-center gap-1 rounded-md border border-[#CDE5FF] bg-[#E8F2FF] px-2 py-0.5 text-[11px] font-medium text-[#003355] transition hover:bg-blue-100"
						title="Clear Search"
					>
						<span>"{searchQuery.trim()}"</span>
						<span class="font-bold">×</span>
					</button>
				{/if}
			{/if}

			<span class="text-stone-300">•</span>

			{#if activeFilterCount > 0 || selectedCategory !== 'ALL'}
				<button
					type="button"
					onclick={onReset}
					class="text-[11px] font-semibold text-stone-500 hover:text-stone-800 hover:underline"
				>
					Reset All
				</button>
				<span class="text-stone-300">•</span>
			{/if}

			<button
				type="button"
				onclick={() => (isExpanded = !isExpanded)}
				class="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1976D2] hover:underline"
				aria-label={isExpanded ? 'Hide advanced search options' : 'Open advanced search options'}
			>
				<svg class="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
					<circle cx="11" cy="11" r="8"></circle>
					<line x1="21" y1="21" x2="16.65" y2="16.65"></line>
				</svg>
				<span>{isExpanded ? 'Hide Advanced Search' : 'Advanced Search'}</span>
			</button>
		</div>

		<!-- Right Side: Funnel Icon Toggle Button -->
		<div class="flex items-center gap-3">
			<button
				type="button"
				onclick={() => (isExpanded = !isExpanded)}
				class="relative inline-flex items-center justify-center rounded-lg border p-1.5 shadow-2xs transition {isExpanded || activeFilterCount > 0
					? 'border-[#B0C7EA] bg-[#F0F5FC] text-[#041E49]'
					: 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'}"
				aria-expanded={isExpanded}
				aria-controls="catalog-advanced-filters"
				aria-label={isExpanded ? 'Collapse advanced search' : 'Expand advanced search'}
				title={isExpanded ? 'Collapse advanced search' : 'Expand advanced search'}
			>
				<svg class="h-4 w-4 text-[#1976D2]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
					<path stroke-linecap="round" stroke-linejoin="round" d="M12 3c2.755 0 5.455.232 8.083.678.539.09.917.556.917 1.096v1.044a2.25 2.25 0 01-.659 1.591l-5.432 5.432a2.25 2.25 0 00-.659 1.591v2.927a2.25 2.25 0 01-1.244 2.013L9.75 21v-6.568a2.25 2.25 0 00-.659-1.591L3.659 7.409A2.25 2.25 0 013 5.818V4.774c0-.54.378-1.007.917-1.096A48.32 48.32 0 0112 3z" />
				</svg>
				{#if activeFilterCount > 0}
					<span class="absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#1976D2] px-1 text-[10px] font-bold text-white shadow-2xs">
						{activeFilterCount}
					</span>
				{/if}
			</button>
		</div>
	</div>

	<!-- Collapsible Section: Omnix Hierarchy Dropdowns + Quick Search -->
	{#if isExpanded}
		<div id="catalog-advanced-filters" class="mt-4 border-t border-stone-100 pt-4 animate-in fade-in duration-200">
			<!-- Row 2: Omnix Catalog Hierarchy Filters (Country -> Section -> Set -> Theme) -->
			<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
				<!-- Country -->
				<div>
					<label for="catalog-country" class="block text-[11px] font-semibold tracking-wider text-stone-500 uppercase">
						Country
					</label>
					<select
						id="catalog-country"
						value={selectedCountry}
						onchange={(e) => onCountryChange((e.currentTarget as HTMLSelectElement).value)}
						class="mt-1 w-full rounded-lg border border-stone-300 bg-[#F4F6F9] px-3 py-1.5 text-xs text-stone-900 focus:border-[#1976D2] focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#1976D2]"
					>
						<option value="ALL">All Countries ({catalogOptions.countries.length})</option>
						{#each catalogOptions.countries as c}
							<option value={c}>{c}</option>
						{/each}
					</select>
				</div>

				<!-- Section -->
				<div>
					<label for="catalog-section" class="block text-[11px] font-semibold tracking-wider text-stone-500 uppercase">
						Section
					</label>
					<select
						id="catalog-section"
						value={selectedSection}
						onchange={(e) => onSectionChange((e.currentTarget as HTMLSelectElement).value)}
						class="mt-1 w-full rounded-lg border border-stone-300 bg-[#F4F6F9] px-3 py-1.5 text-xs text-stone-900 focus:border-[#1976D2] focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#1976D2]"
					>
						<option value="ALL">All Sections ({catalogOptions.sections.length})</option>
						{#each catalogOptions.sections as sec}
							<option value={sec}>{sec}</option>
						{/each}
					</select>
				</div>

				<!-- Set / Series -->
				<div>
					<label for="catalog-set" class="block text-[11px] font-semibold tracking-wider text-stone-500 uppercase">
						Set / Series
					</label>
					<select
						id="catalog-set"
						value={selectedSet}
						onchange={(e) => onSetChange((e.currentTarget as HTMLSelectElement).value)}
						class="mt-1 w-full rounded-lg border border-stone-300 bg-[#F4F6F9] px-3 py-1.5 text-xs text-stone-900 focus:border-[#1976D2] focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#1976D2]"
					>
						<option value="ALL">All Sets ({catalogOptions.sets.length})</option>
						{#each catalogOptions.sets as s}
							<option value={s}>{s}</option>
						{/each}
					</select>
				</div>

				<!-- Theme -->
				<div>
					<label for="catalog-theme" class="block text-[11px] font-semibold tracking-wider text-stone-500 uppercase">
						Theme
					</label>
					<select
						id="catalog-theme"
						value={selectedTheme}
						onchange={(e) => onThemeChange((e.currentTarget as HTMLSelectElement).value)}
						class="mt-1 w-full rounded-lg border border-stone-300 bg-[#F4F6F9] px-3 py-1.5 text-xs text-stone-900 focus:border-[#1976D2] focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#1976D2]"
					>
						<option value="ALL">All Themes ({catalogOptions.themes.length})</option>
						{#each catalogOptions.themes as t}
							<option value={t}>{t}</option>
						{/each}
					</select>
				</div>
			</div>

			<!-- Row 3: Quick Search Input & Action Buttons -->
			<div class="mt-3 flex items-center gap-2 border-t border-stone-100 pt-3">
				<div class="relative flex-1">
					<input
						id="catalog-search"
						type="search"
						value={searchQuery}
						oninput={(e) => onSearchChange((e.currentTarget as HTMLInputElement).value)}
						placeholder="Quick search: title, year, KM#, Spink#, grade, variety..."
						class="w-full rounded-lg border border-stone-300 bg-[#F4F6F9] px-3.5 py-1.5 text-xs text-stone-900 placeholder:text-stone-400 focus:border-[#1976D2] focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#1976D2]"
					/>
				</div>
				<button
					type="button"
					onclick={onReset}
					class="rounded-lg border border-stone-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-stone-700 shadow-2xs transition hover:bg-stone-50"
					title="Reset all filters"
				>
					Reset
				</button>
				<button
					type="button"
					onclick={() => (isExpanded = false)}
					class="rounded-lg border border-stone-200 bg-stone-100 px-3 py-1.5 text-xs font-medium text-stone-600 transition hover:bg-stone-200/80"
					title="Close filter drawer"
				>
					Close
				</button>
			</div>
		</div>
	{/if}
</div>
