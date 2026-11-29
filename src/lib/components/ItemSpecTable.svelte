<!-- Copyright (C) 2026 Robert Scott -->
<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
	import type { ListingItemDetails } from '$lib/server/adapters/StoreAdapter';
	import { sanitizeUrl } from '$lib/utils/markdown';
	import { formatNumismaticTitle } from '$lib/utils/numismatics';

	interface Props {
		item: ListingItemDetails;
		sku?: string | null;
		displayNotes?: string | null;
	}

	let { item, sku, displayNotes }: Props = $props();

	const hiddenKeys = new Set([
		'images',
		'image',
		'original_filename',
		'filename',
		'grade',
		'condition',
		'condition_grade',
		'raw_condition_grade',
		'drupal_nid',
		'sku',
		'source',
		'price',
		'notes'
	]);
</script>

<div class="rounded-2xl border border-stone-200/90 bg-store-card-bg p-3.5 sm:p-4 shadow-xs">
	<h2 class="text-xs font-medium tracking-wide text-stone-500 uppercase">Details</h2>
	<dl class="mt-1.5 grid grid-cols-1 gap-x-6 sm:grid-cols-2 text-xs sm:text-[13px]">
		{#if sku || item.sku}
			<div class="flex justify-between gap-2 border-b border-stone-200/60 py-1">
				<dt class="text-stone-500">Item Number</dt>
				<dd class="font-mono font-semibold text-stone-900 text-right">{sku || item.sku}</dd>
			</div>
		{/if}
		<div class="flex justify-between gap-2 border-b border-stone-200/60 py-1">
			<dt class="text-stone-500">Country</dt>
			<dd class="font-medium text-stone-800 text-right">{item.countryName || item.countryCode}</dd>
		</div>
		{#if item.section || item.attributes?.section}
			<div class="flex justify-between gap-2 border-b border-stone-200/60 py-1">
				<dt class="text-stone-500">Catalog Section</dt>
				<dd class="font-medium text-stone-800 text-right">{item.section || item.attributes?.section}</dd>
			</div>
		{/if}
		{#if item.set || item.attributes?.set}
			<div class="flex justify-between gap-2 border-b border-stone-200/60 py-1">
				<dt class="text-stone-500">Set / Series</dt>
				<dd class="font-medium text-stone-800 text-right">{item.set || item.attributes?.set}</dd>
			</div>
		{/if}
		{#if item.theme || item.attributes?.theme}
			<div class="flex justify-between gap-2 border-b border-stone-200/60 py-1">
				<dt class="text-stone-500">Theme</dt>
				<dd class="font-medium text-stone-800 text-right">{item.theme || item.attributes?.theme}</dd>
			</div>
		{/if}
		{#if item.issueYear}
			<div class="flex justify-between gap-2 border-b border-stone-200/60 py-1">
				<dt class="text-stone-500">Issue Year</dt>
				<dd class="font-medium text-stone-800 text-right">{item.issueYear}</dd>
			</div>
		{/if}
		{#if item.faceValue}
			<div class="flex justify-between gap-2 border-b border-stone-200/60 py-1">
				<dt class="text-stone-500">Denomination</dt>
				<dd class="font-medium text-stone-800 text-right">{item.faceValue}</dd>
			</div>
		{/if}
		{#if item.certification?.service}
			<div class="flex justify-between gap-2 border-b border-stone-200/60 py-1">
				<dt class="text-stone-500">Certification</dt>
				<dd class="font-medium text-stone-800 text-right">
					{item.certification.service} {item.certification.grade}
					{#if item.certification.verificationUrl}
						<a
							href={sanitizeUrl(item.certification.verificationUrl)}
							target="_blank"
							rel="noopener noreferrer"
							class="ml-1 text-xs text-amber-700 underline"
						>
							Verify #{item.certification.certNumber} ↗
						</a>
					{/if}
				</dd>
			</div>
		{/if}
		{#if item.catalogReferences && item.catalogReferences.length > 0}
			<div class="flex justify-between gap-2 border-b border-stone-200/60 py-1">
				<dt class="text-stone-500">Catalog References</dt>
				<dd class="font-mono text-xs font-medium text-stone-800 text-right">
					{item.catalogReferences.map((r) => `${r.publisher} ${r.code}`).join(' • ')}
				</dd>
			</div>
		{/if}
		{#if item.attributes}
			{#each Object.entries(item.attributes) as [key, value]}
				{#if value !== null && value !== undefined && value !== '' && !hiddenKeys.has(key.trim().toLowerCase())}
					<div class="flex justify-between gap-2 border-b border-stone-200/60 py-1">
						<dt class="capitalize text-stone-500">{key.replace(/([A-Z])/g, ' $1')}</dt>
						<dd class="font-medium text-stone-800 text-right">{value}</dd>
					</div>
				{/if}
			{/each}
		{/if}
		{#if item.title}
			<div class="flex justify-between gap-3 border-b border-stone-200/60 py-1 sm:col-span-2">
				<dt class="text-stone-500 shrink-0">Description</dt>
				<dd class="font-medium text-stone-800 text-right">{formatNumismaticTitle(item.title, item.countryName)}</dd>
			</div>
		{/if}
	</dl>
</div>
