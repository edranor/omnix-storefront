<script lang="ts">
	import type { ListingItemDetails } from '$lib/server/adapters/StoreAdapter';
	import {
		getDisplayCollectorNote,
		getDisplayFaceValue,
		getDisplayGradeLabel,
		formatNumismaticTitle
	} from '$lib/utils/numismatics';
	import { bundleStore } from '$lib/stores/bundleStore';

	interface Props {
		id: string;
		inventoryItemId?: string;
		sku?: string;
		slug?: string;
		status: string;
		targetChannel: string;
		askingPrice: number;
		currency: string;
		item: ListingItemDetails;
		viewMode?: 'grid' | 'list';
		fromView?: 'countries' | 'new-arrivals' | 'items';
		showCountry?: boolean;
		onImageClick?: (item: ListingItemDetails, askingPrice: number, currency: string, slug?: string) => void;
	}

	let {
		id,
		inventoryItemId,
		sku,
		slug,
		status,
		targetChannel,
		askingPrice,
		currency,
		item,
		viewMode = 'grid',
		fromView,
		showCountry = true,
		onImageClick
	}: Props = $props();

	const effectiveInventoryId = $derived(inventoryItemId || id);
	const effectiveSku = $derived(sku || item.sku);
	const isInBundle = $derived($bundleStore.some((b) => b.inventoryItemId === effectiveInventoryId));

	const derivedBundleTitle = $derived.by(() => {
		const parts = [
			item.countryName || item.countryCode,
			item.issueYear ? String(item.issueYear) : null,
			getDisplayFaceValue(item)
		].filter(Boolean);
		return parts.length > 0 ? parts.join(' ') : formatNumismaticTitle(item.title, item.countryName);
	});

	function handleToggleBundle(e: MouseEvent) {
		e.preventDefault();
		e.stopPropagation();
		bundleStore.toggle({
			inventoryItemId: effectiveInventoryId,
			listingId: id,
			slug,
			sku: effectiveSku,
			title: derivedBundleTitle,
			askingPrice,
			currency,
			imageHash: primaryImage?.hash
		});
	}

	const itemHref = $derived(
		fromView === 'new-arrivals'
			? `/item/${slug || id}?from=new-arrivals`
			: `/item/${slug || id}`
	);

	const primaryImage = $derived(
		item.imageHashes?.find((i) => i.role === 'PRIMARY_OBVERSE') || item.imageHashes?.[0] || null
	);

	const collectorNote = $derived(getDisplayCollectorNote(item));
	const gradeLabel = $derived(getDisplayGradeLabel(item, Boolean(collectorNote)));
	const listGradeLabel = $derived(getDisplayGradeLabel(item, false));

	const gradeTooltip = $derived.by(() => {
		if (item.conditionName && item.conditionCode && item.conditionName !== item.conditionCode) {
			return `${item.conditionName} (${item.conditionCode})`;
		}
		return item.conditionName || item.conditionCode || '';
	});

	function formatPrice(amount: number, curr: string): string {
		const symbols: Record<string, string> = { GBP: '£', USD: '$', EUR: '€' };
		const sym = symbols[curr] || `${curr} `;
		return `${sym}${amount.toFixed(2)}`;
	}
</script>

{#if viewMode === 'grid'}
	<!-- Omnix Catalog Gallery View (Clean Portrait Tile) -->
	<a
		href={itemHref}
		class="group flex flex-col justify-between overflow-hidden rounded-xl border border-stone-200/90 bg-[#FAFAFA] p-3 shadow-2xs transition duration-150 hover:-translate-y-0.5 hover:border-[#1976D2]/60 hover:shadow-md"
		style="background-color: var(--store-card-bg, #FAFAFA);"
	>
		<div>
			<!-- Clean Pure White Image Surface -->
			<div
				class="relative flex h-28 w-full items-center justify-center overflow-hidden rounded-lg bg-white p-1.5 group/img"
			>
				{#if primaryImage}
					<img
						src="/api/v1/images/{primaryImage.hash}"
						alt={derivedBundleTitle}
						loading="lazy"
						decoding="async"
						class="max-h-full max-w-full object-contain transition duration-200 group-hover:scale-105"
					/>
					{#if onImageClick}
						<button
							type="button"
							onclick={(e) => {
								e.preventDefault();
								e.stopPropagation();
								onImageClick(item, askingPrice, currency, slug || id);
							}}
							class="absolute bottom-1 right-1 flex items-center justify-center rounded-md bg-stone-900/75 p-1 text-white opacity-0 shadow-xs backdrop-blur-xs transition group-hover/img:opacity-100 hover:bg-stone-900 cursor-pointer"
							title="Quick zoom"
							aria-label="Quick zoom"
						>
							<svg class="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
								<circle cx="11" cy="11" r="8"></circle>
								<line x1="21" y1="21" x2="16.65" y2="16.65"></line>
								<line x1="11" y1="8" x2="11" y2="14"></line>
								<line x1="8" y1="11" x2="14" y2="11"></line>
							</svg>
						</button>
					{/if}
				{:else}
					<div class="flex h-full items-center justify-center text-[10px] text-stone-400">No Image</div>
				{/if}
			</div>

			<!-- Structured Numismatic Hierarchy -->
			<div class="mt-2.5 text-center space-y-0.5">
				<!-- Country (only when viewing multiple countries) -->
				{#if showCountry && (item.countryName || item.countryCode)}
					<div class="text-[11px] font-semibold tracking-wider text-stone-500 uppercase">
						{item.countryName || item.countryCode}
					</div>
				{/if}

				<!-- Year + Denomination on one line -->
				<div class="text-sm font-bold text-stone-900 transition group-hover:text-[#1976D2]">
					{#if item.issueYear}
						<span class="mr-1 font-semibold text-stone-600">{item.issueYear}</span>
					{/if}
					<span>{getDisplayFaceValue(item)}</span>
				</div>

				<!-- Section Name -->
				{#if item.section || item.attributes?.section}
					<div class="text-[10px] font-medium tracking-wide text-stone-500 uppercase">
						{item.section || item.attributes?.section}
					</div>
				{/if}

				<!-- Plain Centered Grade • Note Subtitle Line -->
				{#if gradeLabel || collectorNote}
					<div
						class="truncate text-xs text-stone-500"
						title={[gradeTooltip, collectorNote].filter(Boolean).join(' — ')}
					>
						{#if gradeLabel}
							<span class="font-semibold text-stone-600">{gradeLabel}</span>
						{/if}
						{#if gradeLabel && collectorNote}
							<span class="mx-1 text-stone-300">•</span>
						{/if}
						{#if collectorNote}
							<span>{collectorNote}</span>
						{/if}
					</div>
				{/if}

				<!-- Catalog References (quiet metadata) -->
				{#if item.catalogReferences && item.catalogReferences.length > 0}
					<div class="line-clamp-1 text-[10px] font-mono text-stone-400">
						{item.catalogReferences.map((r) => `${r.publisher} ${r.code}`).join(', ')}
					</div>
				{/if}
			</div>
		</div>

		<!-- Bottom Container: Price & Purchase / eBay Link Centered -->
		<div class="mt-3 flex items-center justify-between gap-2.5 border-t border-stone-200/70 pt-2.5">
			<span class="text-base font-bold leading-none text-stone-900 {status === 'SOLD' ? 'line-through opacity-60' : ''}">
				{formatPrice(askingPrice, currency)}
			</span>

			{#if status === 'SOLD'}
				<span class="inline-flex min-h-[36px] items-center justify-center rounded-lg bg-stone-100 px-3.5 py-2 text-xs font-semibold leading-none text-stone-500">
					Sold
				</span>
			{:else if status === 'RESERVED'}
				<span class="inline-flex min-h-[36px] items-center justify-center rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-semibold leading-none text-amber-800">
					On Hold
				</span>
			{:else if targetChannel === 'ebay'}
				<span
					class="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg border border-stone-300 bg-white px-4 py-2 text-xs font-bold leading-none text-stone-800 shadow-xs transition group-hover:border-[#1976D2] group-hover:bg-blue-50/40 group-hover:text-[#1976D2] sm:text-sm"
					title="Listed on eBay"
				>
					<span>eBay</span>
					<span class="text-xs text-stone-400 group-hover:text-[#1976D2]">↗</span>
				</span>
			{:else if targetChannel === 'colnect'}
				<span
					class="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-xs font-bold leading-none text-blue-700 shadow-xs transition group-hover:bg-blue-100 sm:text-sm"
					title="Listed on Colnect"
				>
					<span>Colnect</span>
					<span class="text-xs opacity-75">↗</span>
				</span>
			{:else}
				<button
					type="button"
					onclick={handleToggleBundle}
					class="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold leading-none shadow-xs transition cursor-pointer sm:text-sm {isInBundle
						? 'border border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700'
						: 'bg-[#1976D2] text-white hover:bg-[#1565C0]'}"
					title={isInBundle ? 'Remove from basket' : 'Add to basket'}
				>
					{#if isInBundle}
						<span>In Basket ✓</span>
					{:else}
						<span>Buy</span>
						<svg class="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
							<circle cx="9" cy="21" r="1"></circle>
							<circle cx="20" cy="21" r="1"></circle>
							<path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"></path>
						</svg>
					{/if}
				</button>
			{/if}
		</div>
	</a>
{:else}
	<!-- Omnix Catalog Card / List View (Horizontal Row with Detailed Specs) -->
	<a
		href={itemHref}
		class="group flex flex-col gap-4 overflow-hidden rounded-xl border border-stone-200/90 bg-[#FAFAFA] p-3.5 shadow-2xs transition duration-150 hover:-translate-y-0.5 hover:border-[#1976D2]/60 hover:shadow-md sm:flex-row sm:items-center sm:justify-between"
		style="background-color: var(--store-card-bg, #FAFAFA);"
	>
		<div class="flex items-center gap-4">
			<!-- Clean Thumbnail in pure white container -->
			<div
				class="relative flex h-20 w-20 flex-shrink-0 items-center justify-center rounded-lg border border-stone-100 bg-white p-1 group/img"
			>
				{#if primaryImage}
					<img
						src="/api/v1/images/{primaryImage.hash}"
						alt={derivedBundleTitle}
						loading="lazy"
						decoding="async"
						class="max-h-full max-w-full object-contain transition duration-200 group-hover:scale-105"
					/>
					{#if onImageClick}
						<button
							type="button"
							onclick={(e) => {
								e.preventDefault();
								e.stopPropagation();
								onImageClick(item, askingPrice, currency, slug || id);
							}}
							class="absolute bottom-1 right-1 flex items-center justify-center rounded-md bg-stone-900/75 p-1 text-white opacity-0 shadow-xs backdrop-blur-xs transition group-hover/img:opacity-100 hover:bg-stone-900 cursor-pointer"
							title="Quick zoom"
							aria-label="Quick zoom"
						>
							<svg class="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
								<circle cx="11" cy="11" r="8"></circle>
								<line x1="21" y1="21" x2="16.65" y2="16.65"></line>
								<line x1="11" y1="8" x2="11" y2="14"></line>
								<line x1="8" y1="11" x2="14" y2="11"></line>
							</svg>
						</button>
					{/if}
				{:else}
					<div class="text-[10px] text-stone-400">No Image</div>
				{/if}
			</div>

			<!-- Specs & Details: Line 1 = Country (if multi-country), Face Value, Year; Line 2 = Section/Catalogs; Line 3 = [Condition] [Note] -->
			<div>
				<div class="flex flex-wrap items-baseline gap-1.5">
					{#if showCountry && (item.countryName || item.countryCode)}
						<span class="mr-0.5 text-xs font-semibold uppercase tracking-wider text-stone-500">
							{item.countryName || item.countryCode}
						</span>
					{/if}
					{#if item.issueYear}
						<span class="text-sm font-semibold text-stone-600">
							{item.issueYear}
						</span>
					{/if}
					<span class="text-sm font-bold text-stone-900 transition group-hover:text-[#1976D2]">
						{getDisplayFaceValue(item)}
					</span>
				</div>

				{#if item.section || item.attributes?.section || (item.catalogReferences && item.catalogReferences.length > 0)}
					<div class="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-stone-400">
						{#if item.section || item.attributes?.section}
							<span class="font-medium text-stone-500">
								{item.section || item.attributes?.section}
							</span>
						{/if}
						{#if item.catalogReferences && item.catalogReferences.length > 0}
							{#if item.section || item.attributes?.section}<span>•</span>{/if}
							<span class="font-mono text-[11px] text-stone-400">
								{item.catalogReferences.map((r) => `${r.publisher} ${r.code}`).join(', ')}
							</span>
						{/if}
					</div>
				{/if}

				{#if listGradeLabel || collectorNote}
					<div
						class="mt-1 text-xs text-stone-500"
						title={[gradeTooltip, collectorNote].filter(Boolean).join(' — ')}
					>
						{#if listGradeLabel}
							<span class="font-semibold text-stone-600">{listGradeLabel}</span>
						{/if}
						{#if listGradeLabel && collectorNote}
							<span class="mx-1.5 text-stone-300">•</span>
						{/if}
						{#if collectorNote}
							<span>{collectorNote}</span>
						{/if}
					</div>
				{/if}
			</div>
		</div>

		<!-- Price & Buy Action -->
		<div class="flex items-center justify-between gap-4 border-t border-stone-200/60 pt-3 sm:border-t-0 sm:pt-0 sm:flex-col sm:items-end sm:justify-center">
			<div class="text-right">
				<div class="text-base font-bold text-stone-900 {status === 'SOLD' ? 'line-through opacity-60' : ''}">
					{formatPrice(askingPrice, currency)}
				</div>
			</div>

			{#if status === 'SOLD'}
				<span class="inline-flex min-h-[38px] items-center justify-center rounded-lg bg-stone-100 px-4 py-2 text-xs font-semibold text-stone-500 sm:text-sm">
					Sold
				</span>
			{:else if status === 'RESERVED'}
				<span class="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-800 sm:text-sm">
					On Hold
				</span>
			{:else if targetChannel === 'ebay'}
				<span class="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-stone-300 bg-white px-4 py-2 text-xs font-bold text-stone-800 shadow-xs transition group-hover:border-[#1976D2] group-hover:bg-blue-50/40 group-hover:text-[#1976D2] sm:text-sm" title="Listed on eBay">
					<span>eBay</span>
					<span class="text-xs text-stone-400 group-hover:text-[#1976D2]">↗</span>
				</span>
			{:else if targetChannel === 'colnect'}
				<span class="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-xs font-bold text-blue-700 shadow-xs transition group-hover:bg-blue-100 sm:text-sm" title="Listed on Colnect">
					<span>Colnect</span>
					<span class="text-xs opacity-80">↗</span>
				</span>
			{:else}
				<button
					type="button"
					onclick={handleToggleBundle}
					class="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold shadow-xs transition cursor-pointer sm:text-sm {isInBundle
						? 'border border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700'
						: 'bg-[#1976D2] text-white hover:bg-[#1565C0]'}"
					title={isInBundle ? 'Remove from basket' : 'Add to basket'}
				>
					{#if isInBundle}
						<span>In Basket ✓</span>
					{:else}
						<span>Buy</span>
						<svg class="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
							<circle cx="9" cy="21" r="1"></circle>
							<circle cx="20" cy="21" r="1"></circle>
							<path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"></path>
						</svg>
					{/if}
				</button>
			{/if}
		</div>
	</a>
{/if}
