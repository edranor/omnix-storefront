<!-- Copyright (C) 2026 Robert Scott -->
<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
	import { renderMarkdown } from '$lib/utils/markdown';

	let { data } = $props();
	const about = $derived(data.storefront.aboutPage);
	const branding = $derived(data.storefront.branding);
</script>

<svelte:head>
	<title>{about.headline} — {branding.storeName}</title>
	<meta name="description" content="About {branding.storeName} — numismatic profile, collecting philosophy, and trade affiliations." />
</svelte:head>

<div class="mx-auto max-w-4xl space-y-8">
	<div class="rounded-2xl border border-stone-200/90 bg-white p-6 shadow-2xs sm:p-8">
		<h1 class="text-xl font-medium text-stone-900 sm:text-2xl">
			{about.headline}
		</h1>

		<div class="mt-5 border-t border-stone-100 pt-5 text-stone-700">
			{@html renderMarkdown(about.bodyMarkdown)}
		</div>

		<!-- Direct Action Callouts -->
		<div class="mt-8 flex flex-col gap-4 rounded-xl border border-stone-200 bg-stone-50/80 p-5 sm:flex-row sm:items-center sm:justify-between">
			<div>
				<div class="text-sm font-medium text-stone-900">Have a question or want-list?</div>
				<div class="text-xs text-stone-500">Contact directly with any inquiries or custom requests.</div>
			</div>
			<div class="flex items-center gap-3">
				<a
					href="/contact"
					class="rounded-lg border border-stone-300 bg-white px-4 py-2 text-xs font-medium text-stone-800 shadow-2xs transition hover:bg-stone-50"
				>
					Contact Seller
				</a>
				<a
					href="/terms"
					class="rounded-lg px-3 py-2 text-xs font-medium text-stone-600 transition hover:text-stone-900"
				>
					Terms of Sale
				</a>
			</div>
		</div>
	</div>
</div>
