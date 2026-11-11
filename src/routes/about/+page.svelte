<script lang="ts">
	import { renderMarkdown } from '$lib/utils/markdown';

	let { data } = $props();
	const about = $derived(data.storefront.aboutPage);
	const branding = $derived(data.storefront.branding);
	const contact = $derived(data.storefront.contactPage);
</script>

<svelte:head>
	<title>{about.headline} — {branding.storeName}</title>
	<meta name="description" content="About {branding.storeName} — numismatic profile, collecting philosophy, and trade affiliations." />
</svelte:head>

<div class="mx-auto max-w-4xl space-y-8">
	<div class="rounded-2xl border border-store-chip-border/90 bg-store-card-bg p-6 shadow-2xs sm:p-8">
		<h1 class="text-xl font-bold text-store-header-text sm:text-2xl">
			{about.headline}
		</h1>

		<div class="mt-5 border-t border-stone-100 pt-5 text-stone-700">
			{@html renderMarkdown(about.bodyMarkdown)}
		</div>

		<!-- Direct Action Callouts -->
		<div class="mt-8 flex flex-col gap-4 rounded-xl border border-store-chip-border/80 bg-store-surface-tint/80 p-5 sm:flex-row sm:items-center sm:justify-between">
			<div>
				<div class="text-sm font-semibold text-store-header-text">Have a question or want-list?</div>
				<div class="text-xs text-stone-500">Contact directly with any inquiries or custom requests.</div>
			</div>
			<div class="flex items-center gap-3">
				<a
					href="/contact"
					class="rounded-lg bg-store-accent px-4 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-store-accent-dark"
				>
					Contact Seller
				</a>
				<a
					href="/terms"
					class="rounded-lg px-3 py-2 text-xs font-medium text-store-header-text transition hover:underline"
				>
					Terms of Sale
				</a>
			</div>
		</div>
	</div>
</div>
