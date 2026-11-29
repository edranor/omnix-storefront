<!-- Copyright (C) 2026 Robert Scott -->
<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
	import { groupSectionsByType } from '$lib/utils/numismatics';

	interface Props {
		open: boolean;
		selectedSection: string;
		selectedSet: string;
		selectedTheme: string;
		minPrice?: string;
		maxPrice?: string;
		pricePresets?: { label: string; min: string; max: string }[];
		sections: string[];
		sets: string[];
		themes: string[];
		onApply: (section: string, set: string, theme: string, minPrice: string, maxPrice: string) => void;
		onClose: () => void;
	}

	let {
		open,
		selectedSection,
		selectedSet,
		selectedTheme,
		minPrice = '',
		maxPrice = '',
		pricePresets = [],
		sections,
		sets,
		themes,
		onApply,
		onClose
	}: Props = $props();

	// Local buffer so changes are applied on "Apply"
	let localSection = $state('ALL');
	let localSet = $state('ALL');
	let localTheme = $state('ALL');
	let localMinPrice = $state('');
	let localMaxPrice = $state('');

	const groupedSections = $derived(groupSectionsByType(sections.map((s) => ({ name: s }))));

	$effect(() => {
		if (open) {
			localSection = selectedSection;
			localSet = selectedSet;
			localTheme = selectedTheme;
			localMinPrice = minPrice;
			localMaxPrice = maxPrice;
		}
	});

	function handleFormSubmit(e: SubmitEvent) {
		e.preventDefault();
		onApply(localSection, localSet, localTheme, localMinPrice.trim(), localMaxPrice.trim());
		onClose();
	}

	function handleReset() {
		localSection = 'ALL';
		localSet = 'ALL';
		localTheme = 'ALL';
		localMinPrice = '';
		localMaxPrice = '';
		onApply('ALL', 'ALL', 'ALL', '', '');
		onClose();
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape' && open) {
			onClose();
		}
	}
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open}
	<div
		class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-xs animate-in fade-in duration-150"
		role="dialog"
		aria-modal="true"
		aria-labelledby="advanced-search-title"
	>
		<!-- svelte-ignore a11y_click_events_have_key_events -->
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="w-full max-w-lg overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-2xl animate-in zoom-in-95 duration-150"
			onclick={(e) => e.stopPropagation()}
		>
			<!-- Dialog Header -->
			<div class="flex items-center justify-between border-b border-stone-100 bg-store-surface-tint px-5 py-4">
				<div class="flex items-center gap-2">
					<div class="flex h-7 w-7 items-center justify-center rounded-lg bg-store-chip-bg text-store-accent">
						<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
							<circle cx="11" cy="11" r="8"></circle>
							<line x1="21" y1="21" x2="16.65" y2="16.65"></line>
						</svg>
					</div>
					<div>
						<h2 id="advanced-search-title" class="text-sm font-bold text-stone-900">
							Advanced Search
						</h2>
						<p class="text-[11px] text-stone-500">Filter by section, set, or theme</p>
					</div>
				</div>

				<button
					type="button"
					onclick={onClose}
					class="rounded-lg p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
					aria-label="Close dialog"
				>
					<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
						<line x1="18" y1="6" x2="6" y2="18"></line>
						<line x1="6" y1="6" x2="18" y2="18"></line>
					</svg>
				</button>
			</div>

			<!-- Dialog Body: Section, Set, Theme Dropdowns -->
			<form onsubmit={handleFormSubmit} class="p-5 space-y-4">
				<!-- Section -->
				<div>
					<label for="adv-section" class="block text-xs font-semibold text-stone-700">
						Section
					</label>
					<select
						id="adv-section"
						bind:value={localSection}
						class="mt-1 w-full rounded-lg border border-stone-300 bg-stone-50/60 px-3 py-2 text-xs text-stone-900 focus:border-store-accent focus:bg-white focus:outline-hidden"
					>
						<option value="ALL">All Sections ({sections.length})</option>
						{#if groupedSections.length > 1}
							{#each groupedSections as group}
								<optgroup label={group.label}>
									{#each group.items as sec}
										<option value={sec.name}>{sec.name}</option>
									{/each}
								</optgroup>
							{/each}
						{:else}
							{#each sections as sec}
								<option value={sec}>{sec}</option>
							{/each}
						{/if}
					</select>
				</div>

				<!-- Set -->
				<div>
					<label for="adv-set" class="block text-xs font-semibold text-stone-700">
						Set
					</label>
					<select
						id="adv-set"
						bind:value={localSet}
						class="mt-1 w-full rounded-lg border border-stone-300 bg-stone-50/60 px-3 py-2 text-xs text-stone-900 focus:border-store-accent focus:bg-white focus:outline-hidden"
					>
						<option value="ALL">All Sets ({sets.length})</option>
						{#each sets as s}
							<option value={s}>{s}</option>
						{/each}
					</select>
				</div>

				<!-- Theme -->
				<div>
					<label for="adv-theme" class="block text-xs font-semibold text-stone-700">
						Theme
					</label>
					<select
						id="adv-theme"
						bind:value={localTheme}
						class="mt-1 w-full rounded-lg border border-stone-300 bg-stone-50/60 px-3 py-2 text-xs text-stone-900 focus:border-store-accent focus:bg-white focus:outline-hidden"
					>
						<option value="ALL">All Themes ({themes.length})</option>
						{#each themes as t}
							<option value={t}>{t}</option>
						{/each}
					</select>
				</div>

				<!-- Price Range Filter -->
				<div>
					<label for="adv-min-price" class="block text-xs font-semibold text-stone-700">
						Price Range (£)
					</label>
					<div class="mt-1 flex items-center gap-2">
						<div class="relative flex-1">
							<span class="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-xs text-stone-400">£</span>
							<input
								id="adv-min-price"
								type="number"
								step="any"
								min="0"
								placeholder="Min"
								bind:value={localMinPrice}
								class="w-full rounded-lg border border-stone-300 bg-stone-50/60 pl-6 pr-2 py-1.5 text-xs text-stone-900 placeholder:text-stone-400 focus:border-store-accent focus:bg-white focus:outline-hidden"
								aria-label="Minimum price in pounds"
							/>
						</div>
						<span class="text-xs text-stone-400">to</span>
						<div class="relative flex-1">
							<span class="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-xs text-stone-400">£</span>
							<input
								id="adv-max-price"
								type="number"
								step="any"
								min="0"
								placeholder="Max"
								bind:value={localMaxPrice}
								class="w-full rounded-lg border border-stone-300 bg-stone-50/60 pl-6 pr-2 py-1.5 text-xs text-stone-900 placeholder:text-stone-400 focus:border-store-accent focus:bg-white focus:outline-hidden"
								aria-label="Maximum price in pounds"
							/>
						</div>
					</div>

					<!-- Quick Presets -->
					{#if pricePresets && pricePresets.length > 0}
						<div class="mt-2 flex flex-wrap items-center gap-1.5">
							<span class="text-[10px] text-stone-400 font-medium">Quick presets:</span>
							{#each pricePresets as preset}
								<button
									type="button"
									onclick={() => { localMinPrice = preset.min; localMaxPrice = preset.max; }}
									class="rounded-md border border-stone-200 bg-stone-50 px-2 py-0.5 text-[11px] font-medium text-stone-700 transition hover:bg-stone-100 hover:border-stone-300"
								>
									{preset.label}
								</button>
							{/each}
						</div>
					{/if}
				</div>

				<!-- Actions -->
				<div class="mt-6 flex items-center justify-between border-t border-stone-100 pt-4">
					<button
						type="button"
						onclick={handleReset}
						class="text-xs font-semibold text-stone-500 hover:text-stone-800 hover:underline"
					>
						Reset Advanced Fields
					</button>

					<div class="flex items-center gap-2">
						<button
							type="button"
							onclick={onClose}
							class="rounded-lg border border-stone-200 bg-white px-3.5 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-50"
						>
							Cancel
						</button>
						<button
							type="submit"
							class="rounded-lg bg-store-accent px-4 py-1.5 text-xs font-semibold text-white shadow-2xs hover:bg-store-accent-dark"
						>
							Apply Filters
						</button>
					</div>
				</div>
			</form>
		</div>
	</div>
{/if}
