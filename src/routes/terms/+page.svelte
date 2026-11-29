<!-- Copyright (C) 2026 Robert Scott -->
<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
	import { renderMarkdown } from '$lib/utils/markdown';

	let { data } = $props();
	const terms = $derived(data.storefront.termsPage);
	const branding = $derived(data.storefront.branding);
</script>

<svelte:head>
	<title>{terms.headline} — {branding.storeName}</title>
</svelte:head>

<div class="mx-auto max-w-4xl space-y-8">
	<div class="rounded-2xl border border-stone-200/90 bg-white p-6 shadow-2xs sm:p-8">
		<h1 class="text-xl font-medium text-stone-900 sm:text-2xl">
			{terms.headline}
		</h1>

		<div class="mt-6 border-t border-stone-100 pt-6">
			{@html renderMarkdown(terms.termsMarkdown)}
		</div>

		{#if terms.shippingAndReturnsMarkdown && terms.shippingAndReturnsMarkdown.trim() !== ''}
			<div
				class="mt-8 rounded-xl border border-stone-200/90 bg-[#FAFAFA] p-6 shadow-2xs"
				style="background-color: var(--store-card-bg, #FAFAFA);"
			>
				{@html renderMarkdown(terms.shippingAndReturnsMarkdown)}
			</div>
		{/if}
	</div>
</div>
