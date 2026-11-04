<script lang="ts">
	import type { ListingItemDetails } from '$lib/server/adapters/StoreAdapter';
	import { getDisplayFaceValue } from '$lib/utils/numismatics';

	interface Props {
		id: string;
		slug?: string;
		status: string;
		targetChannel: string;
		askingPrice: number;
		currency: string;
		item: ListingItemDetails;
		viewMode?: 'grid' | 'list';
		onImageClick?: (item: ListingItemDetails, askingPrice: number, currency: string, slug?: string) => void;
	}

	let { id, slug, status, targetChannel, askingPrice, currency, item, viewMode = 'grid', onImageClick }: Props = $props();

	const primaryImage = $derived(
		item.imageHashes?.find((i) => i.role === 'PRIMARY_OBVERSE') || item.imageHashes?.[0] || null
	);

	function formatPrice(amount: number, curr: string): string {
		const symbols: Record<string, string> = { GBP: '£', USD: '$', EUR: '€' };
		const sym = symbols[curr] || `${curr} `;
		return `${sym}${amount.toFixed(2)}`;
	}
</script>

{#if viewMode === 'grid'}
	<!-- Omnix Catalog Gallery View (Compact Portrait Tile) -->
	<a
		href="/item/{slug || id}"
		class="group flex flex-col justify-between overflow-hidden rounded-xl border border-stone-200/90 bg-[#FAFAFA] p-2.5 shadow-2xs transition duration-150 hover:-translate-y-0.5 hover:border-[#1976D2]/60 hover:shadow-md"
		style="background-color: var(--store-card-bg, #FAFAFA);"
	>
		<div>
			<!-- Clean Pure White Specimen Surface - No Dark Background -->
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="relative flex h-24 w-full items-center justify-center overflow-hidden rounded-lg bg-white p-1 cursor-pointer group/img"
				onclick={(e) => {
					if (onImageClick && primaryImage) {
						e.preventDefault();
						e.stopPropagation();
						onImageClick(item, askingPrice, currency, slug || id);
					}
				}}
			>
				{#if primaryImage}
					<img
						src="/api/v1/images/{primaryImage.hash}"
						alt={item.title}
						class="max-h-full max-w-full object-contain transition duration-200 group-hover:scale-105"
					/>
					<div class="absolute bottom-1 right-1 opacity-0 transition group-hover/img:opacity-100">
						<span class="flex items-center justify-center rounded-md bg-stone-900/75 p-1 text-white shadow-xs backdrop-blur-xs hover:bg-stone-900" title="Quick zoom">
							<svg class="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
								<circle cx="11" cy="11" r="8"></circle>
								<line x1="21" y1="21" x2="16.65" y2="16.65"></line>
								<line x1="11" y1="8" x2="11" y2="14"></line>
								<line x1="8" y1="11" x2="14" y2="11"></line>
							</svg>
						</span>
					</div>
				{:else}
					<div class="flex h-full items-center justify-center text-[10px] text-stone-400">No Image</div>
				{/if}

				{#if status === 'SOLD'}
					<span class="absolute top-1 right-1 rounded bg-red-600 px-1.5 py-0.2 text-[9px] font-bold text-white uppercase shadow-2xs">
						SOLD
					</span>
				{:else if status === 'RESERVED'}
					<span class="absolute top-1 right-1 rounded bg-amber-600 px-1.5 py-0.2 text-[9px] font-bold text-white uppercase shadow-2xs">
						ON HOLD
					</span>
				{/if}
			</div>

			<!-- Category and Condition Pills (wraps onto next line if space is tight) -->
			<div class="mt-2.5 flex flex-wrap items-center justify-center gap-1">
				<span class="inline-flex h-5 items-center justify-center gap-1 rounded border border-[#A3D4CC] bg-[#CCE8E4] px-1.5 text-[10px] font-semibold text-[#003730]">
					<svg class="h-2.5 w-2.5 shrink-0" viewBox="0 0 24 24" fill="currentColor">
						<path d="M18 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zM6 4h5v8l-2.5-1.5L6 12V4z" />
					</svg>
					<span class="inline-flex items-center">{item.categoryCode}</span>
				</span>
				{#if item.certification?.service && item.certification.service !== 'RAW'}
					<span class="inline-flex h-5 items-center justify-center rounded border border-stone-800 bg-stone-900 px-1.5 text-[10px] font-semibold text-white">
						<span class="inline-flex items-center">{item.certification.service} {item.certification.grade}</span>
					</span>
				{:else if item.conditionCode || item.conditionName}
					<span
						class="inline-flex h-5 items-center justify-center rounded border border-[#D1F0E0] bg-[#EAF8F0] px-1.5 text-[10px] font-semibold text-[#1B402D]"
						title={item.conditionName && item.conditionCode && item.conditionName !== item.conditionCode
							? `${item.conditionName} (${item.conditionCode})`
							: (item.conditionName || item.conditionCode)}
					>
						<span class="inline-flex items-center">{item.conditionCode || item.conditionName}</span>
					</span>
				{/if}
			</div>

			<!-- Structured Numismatic Hierarchy -->
			<div class="mt-2 text-center">
				<!-- Line 1: Country -->
				<div class="text-[11px] font-semibold tracking-wider text-stone-500 uppercase">
					{item.countryName || item.countryCode}
				</div>

				<!-- Line 2: Face Value Inscription / Face Value -->
				<div class="mt-0.5 text-xs font-bold text-stone-900 transition group-hover:text-[#1976D2]">
					{getDisplayFaceValue(item)}
				</div>

				<!-- Line 3: Year -->
				{#if item.issueYear}
					<div class="mt-0.5 text-[11px] font-medium text-stone-600">
						{item.issueYear}
					</div>
				{/if}

				<!-- Line 4: Section Name (after Year) -->
				{#if item.section || item.attributes?.section}
					<div class="mt-0.5 text-[10px] font-medium tracking-wide text-stone-500 uppercase">
						{item.section || item.attributes?.section}
					</div>
				{/if}

				<!-- Catalog References (quiet metadata) -->
				{#if item.catalogReferences && item.catalogReferences.length > 0}
					<div class="mt-0.5 line-clamp-1 text-[10px] font-mono text-stone-400">
						{item.catalogReferences.map((r) => `${r.publisher} ${r.code}`).join(', ')}
					</div>
				{/if}
			</div>
		</div>

		<!-- Bottom of Gallery Card: additionalText Pill followed by Price Footer -->
		<div class="mt-3">
			{#if item.additionalText}
				<div class="mb-2 flex justify-center">
					<span class="inline-flex h-5 items-center justify-center rounded border border-amber-200/80 bg-amber-50 px-2 text-[10px] font-semibold text-amber-800 shadow-2xs max-w-full truncate" title={item.additionalText}>
						<span class="truncate">{item.additionalText}</span>
					</span>
				</div>
			{/if}

			<!-- Footer / Price & Buy Action -->
			<div class="flex items-center justify-between border-t border-stone-200/60 pt-2 text-xs">
				<span class="font-bold leading-none text-stone-900 {status === 'SOLD' ? 'line-through opacity-60' : ''}">
					{formatPrice(askingPrice, currency)}
				</span>
				{#if status === 'SOLD'}
					<span class="text-[10px] font-semibold text-stone-400 leading-none">Archived</span>
				{:else if status === 'RESERVED'}
					<span class="text-[10px] font-semibold text-amber-600 leading-none">On Hold</span>
				{:else if targetChannel === 'ebay'}
					<span class="inline-flex items-center gap-0.5 text-[11px] font-semibold leading-none text-stone-700 group-hover:text-[#1976D2]" title="Listed on eBay">
						<span>eBay</span>
						<span class="text-[10px] text-stone-400">↗</span>
					</span>
				{:else if targetChannel === 'colnect'}
					<span class="inline-flex items-center gap-0.5 text-[11px] font-semibold leading-none text-blue-700 group-hover:text-blue-900" title="Listed on Colnect">
						<span>Colnect</span>
						<span class="text-[10px] opacity-70">↗</span>
					</span>
				{:else}
					<span class="inline-flex items-center gap-0.5 text-[11px] font-semibold leading-none text-[#1976D2] group-hover:underline" title="Direct purchase / enquiry">
						<span>Enquire</span>
						<span>→</span>
					</span>
				{/if}
			</div>
		</div>
	</a>
{:else}
	<!-- Omnix Catalog Card / List View (Horizontal Row with Detailed Specs) -->
	<a
		href="/item/{slug || id}"
		class="group flex flex-col gap-4 overflow-hidden rounded-xl border border-stone-200/90 bg-[#FAFAFA] p-3.5 shadow-2xs transition duration-150 hover:-translate-y-0.5 hover:border-[#1976D2]/60 hover:shadow-md sm:flex-row sm:items-center sm:justify-between"
		style="background-color: var(--store-card-bg, #FAFAFA);"
	>
		<div class="flex items-center gap-4">
			<!-- Clean Thumbnail in pure white container -->
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="relative flex h-20 w-20 flex-shrink-0 items-center justify-center rounded-lg border border-stone-100 bg-white p-1 cursor-pointer group/img"
				onclick={(e) => {
					if (onImageClick && primaryImage) {
						e.preventDefault();
						e.stopPropagation();
						onImageClick(item, askingPrice, currency, slug || id);
					}
				}}
			>
				{#if primaryImage}
					<img
						src="/api/v1/images/{primaryImage.hash}"
						alt={item.title}
						class="max-h-full max-w-full object-contain transition duration-200 group-hover:scale-105"
					/>
					<div class="absolute bottom-1 right-1 opacity-0 transition group-hover/img:opacity-100">
						<span class="flex items-center justify-center rounded-md bg-stone-900/75 p-1 text-white shadow-xs backdrop-blur-xs hover:bg-stone-900" title="Quick zoom">
							<svg class="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
								<circle cx="11" cy="11" r="8"></circle>
								<line x1="21" y1="21" x2="16.65" y2="16.65"></line>
								<line x1="11" y1="8" x2="11" y2="14"></line>
								<line x1="8" y1="11" x2="14" y2="11"></line>
							</svg>
						</span>
					</div>
				{:else}
					<div class="text-[10px] text-stone-400">No Image</div>
				{/if}
			</div>

			<!-- Specs & Details -->
			<div>
				<div class="flex flex-wrap items-center gap-1.5">
					<span class="inline-flex h-5 items-center justify-center gap-1 rounded border border-[#A3D4CC] bg-[#CCE8E4] px-1.5 text-[10px] font-semibold text-[#003730]">
						<svg class="h-2.5 w-2.5 shrink-0" viewBox="0 0 24 24" fill="currentColor">
							<path d="M18 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zM6 4h5v8l-2.5-1.5L6 12V4z" />
						</svg>
						<span class="inline-flex items-center">{item.categoryCode}</span>
					</span>
					{#if item.certification?.service && item.certification.service !== 'RAW'}
						<span class="inline-flex h-5 items-center justify-center rounded border border-stone-800 bg-stone-900 px-1.5 text-[10px] font-semibold text-white">
							<span class="inline-flex items-center">{item.certification.service} {item.certification.grade}</span>
						</span>
					{:else if item.conditionCode || item.conditionName}
						<span
							class="inline-flex h-5 items-center justify-center rounded border border-[#D1F0E0] bg-[#EAF8F0] px-1.5 text-[10px] font-semibold text-[#1B402D]"
							title={item.conditionName && item.conditionCode && item.conditionName !== item.conditionCode
								? `${item.conditionName} (${item.conditionCode})`
								: (item.conditionName || item.conditionCode)}
						>
							<span class="inline-flex items-center">{item.conditionCode || item.conditionName}</span>
						</span>
					{/if}
					{#if item.additionalText}
						<span class="inline-flex h-5 items-center justify-center rounded border border-amber-200/80 bg-amber-50 px-1.5 text-[10px] font-semibold text-amber-800" title={item.additionalText}>
							<span class="inline-flex items-center">{item.additionalText}</span>
						</span>
					{/if}
					{#if status === 'SOLD'}
						<span class="inline-flex h-5 items-center justify-center rounded bg-red-600 px-1.5 text-[9px] font-bold text-white uppercase">
							<span class="inline-flex items-center">SOLD</span>
						</span>
					{:else if status === 'RESERVED'}
						<span class="inline-flex h-5 items-center justify-center rounded bg-amber-600 px-1.5 text-[9px] font-bold text-white uppercase">
							<span class="inline-flex items-center">ON HOLD</span>
						</span>
					{/if}
				</div>

				<!-- Structured Numismatic Info in List View: Line 1 = Country, Face Value, Year; Line 2 = Section, Catalogs -->
				<div class="mt-1.5 flex flex-wrap items-baseline gap-2">
					<span class="text-xs font-semibold uppercase tracking-wider text-stone-500">
						{item.countryName || item.countryCode}
					</span>
					<span class="text-sm font-bold text-stone-900 transition group-hover:text-[#1976D2]">
						{getDisplayFaceValue(item)}
					</span>
					{#if item.issueYear}
						<span class="text-xs font-semibold text-stone-600">
							{item.issueYear}
						</span>
					{/if}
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
				<span class="rounded-lg bg-stone-100 px-3.5 py-1.5 text-xs font-semibold text-stone-500">
					Sold
				</span>
			{:else if status === 'RESERVED'}
				<span class="rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-1.5 text-xs font-semibold text-amber-800">
					On Hold
				</span>
			{:else if targetChannel === 'ebay'}
				<span class="inline-flex items-center gap-1.5 rounded-lg bg-stone-900 px-3.5 py-1.5 text-xs font-semibold text-white shadow-2xs transition group-hover:bg-stone-800" title="Listed on eBay">
					<span>eBay</span>
					<span class="text-[11px] opacity-80">↗</span>
				</span>
			{:else if targetChannel === 'colnect'}
				<span class="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white shadow-2xs transition group-hover:bg-blue-800" title="Listed on Colnect">
					<span>Colnect</span>
					<span class="text-[11px] opacity-80">↗</span>
				</span>
			{:else}
				<span class="inline-flex items-center gap-1.5 rounded-lg bg-[#1976D2] px-3.5 py-1.5 text-xs font-semibold text-white shadow-2xs transition group-hover:bg-[#1565C0]" title="Direct purchase / enquiry">
					<span>Enquire</span>
					<span class="text-xs">→</span>
				</span>
			{/if}
		</div>
	</a>
{/if}
