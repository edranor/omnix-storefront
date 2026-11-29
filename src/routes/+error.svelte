<!-- Copyright (C) 2026 Robert Scott -->
<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
	import { page } from '$app/state';

	const status = $derived(page.status || 500);
	const isNotFound = $derived(status === 404);
	const headline = $derived(
		isNotFound ? 'Page or Specimen Not Found' : 'Something Went Wrong'
	);
	const description = $derived(
		isNotFound
			? 'This listing may have been sold, withdrawn, or the address may be incorrect.'
			: page.error?.message || 'An unexpected error occurred while loading this page.'
	);
</script>

<svelte:head>
	<title>{status} — {headline}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<div class="mx-auto my-8 max-w-xl rounded-2xl border border-stone-200 bg-white p-8 text-center shadow-2xs sm:p-10">
	<div class="mx-auto inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-store-chip-bg font-mono text-xl font-bold text-store-header-text">
		{status}
	</div>

	<h1 class="mt-4 text-xl font-bold tracking-tight text-store-header-text sm:text-2xl">
		{headline}
	</h1>

	<p class="mt-2 text-sm text-stone-600">
		{description}
	</p>

	<div class="mt-6 flex flex-wrap items-center justify-center gap-3">
		<a
			href="/"
			class="rounded-lg bg-store-accent px-5 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-store-accent-dark"
		>
			Browse Catalog
		</a>
		<a
			href="/contact"
			class="rounded-lg border border-stone-300 bg-white px-5 py-2.5 text-xs font-semibold text-stone-700 transition hover:bg-stone-50"
		>
			Contact Us
		</a>
	</div>
</div>
