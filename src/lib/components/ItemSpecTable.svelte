<script lang="ts">
	import type { ListingItemDetails } from '$lib/server/adapters/StoreAdapter';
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

<div
	class="rounded-2xl border border-stone-200/90 bg-[#FAFAFA] p-4 sm:p-5 shadow-xs"
	style="background-color: var(--store-card-bg, #FAFAFA);"
>
	<h2 class="text-xs font-medium tracking-wide text-stone-500 uppercase">Details</h2>
	<dl class="mt-2 divide-y divide-stone-200/60 text-sm">
		{#if sku || item.sku}
			<div class="flex justify-between py-1.5">
				<dt class="text-stone-500">Item Number</dt>
				<dd class="font-mono font-semibold text-stone-900">{sku || item.sku}</dd>
			</div>
		{/if}
		<div class="flex justify-between py-1.5">
			<dt class="text-stone-500">Country</dt>
			<dd class="font-medium text-stone-800">{item.countryName || item.countryCode}</dd>
		</div>
		{#if item.section || item.attributes?.section}
			<div class="flex justify-between py-1.5">
				<dt class="text-stone-500">Catalog Section</dt>
				<dd class="font-medium text-stone-800">{item.section || item.attributes?.section}</dd>
			</div>
		{/if}
		{#if item.set || item.attributes?.set}
			<div class="flex justify-between py-1.5">
				<dt class="text-stone-500">Set / Series</dt>
				<dd class="font-medium text-stone-800">{item.set || item.attributes?.set}</dd>
			</div>
		{/if}
		{#if item.theme || item.attributes?.theme}
			<div class="flex justify-between py-1.5">
				<dt class="text-stone-500">Theme</dt>
				<dd class="font-medium text-stone-800">{item.theme || item.attributes?.theme}</dd>
			</div>
		{/if}
		{#if item.issueYear}
			<div class="flex justify-between py-1.5">
				<dt class="text-stone-500">Issue Year</dt>
				<dd class="font-medium text-stone-800">{item.issueYear}</dd>
			</div>
		{/if}
		{#if item.faceValue}
			<div class="flex justify-between py-1.5">
				<dt class="text-stone-500">Denomination / Face Value</dt>
				<dd class="font-medium text-stone-800">{item.faceValue}</dd>
			</div>
		{/if}
		{#if item.certification?.service}
			<div class="flex justify-between py-1.5">
				<dt class="text-stone-500">Certification</dt>
				<dd class="font-medium text-stone-800">
					{item.certification.service} {item.certification.grade}
					{#if item.certification.verificationUrl}
						<a
							href={item.certification.verificationUrl}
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
			<div class="flex justify-between py-1.5">
				<dt class="text-stone-500">Catalog References</dt>
				<dd class="font-mono text-xs font-medium text-stone-800">
					{item.catalogReferences.map((r) => `${r.publisher} ${r.code}`).join(' • ')}
				</dd>
			</div>
		{/if}
		{#if item.title}
			<div class="flex justify-between py-1.5">
				<dt class="text-stone-500">Detail Header Text</dt>
				<dd class="font-medium text-stone-800">{formatNumismaticTitle(item.title, item.countryName)}</dd>
			</div>
		{/if}
		{#if item.attributes}
			{#each Object.entries(item.attributes) as [key, value]}
				{#if value !== null && value !== undefined && value !== '' && !hiddenKeys.has(key.trim().toLowerCase())}
					<div class="flex justify-between py-1.5">
						<dt class="capitalize text-stone-500">{key.replace(/([A-Z])/g, ' $1')}</dt>
						<dd class="font-medium text-stone-800">{value}</dd>
					</div>
				{/if}
			{/each}
		{/if}
	</dl>
</div>
