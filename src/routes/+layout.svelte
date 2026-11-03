<script lang="ts">
	import '../app.css';
	import { page } from '$app/state';
	import OmnixBadge from '$lib/components/OmnixBadge.svelte';
	import OmnixLogo from '$lib/components/OmnixLogo.svelte';
	import HeaderSearchBar from '$lib/components/HeaderSearchBar.svelte';
	import { advancedSearchModalOpen } from '$lib/stores/uiState';

	let { data, children } = $props();
	const branding = $derived(data.storefront.branding);
	const contact = $derived(data.storefront.contactPage);
	const categories = $derived(data.categories || []);
	const countries = $derived(data.countries || []);
</script>

<svelte:head>
	<meta name="generator" content="Omnix Storefront" />
	<meta property="og:site_name" content="{branding.storeName} — Omnix Storefront" />
	<link rel="icon" type="image/svg+xml" href="/omnix-logo.svg" />
</svelte:head>

<div
	class="flex min-h-screen flex-col bg-[#F4F6F9] text-stone-900"
	data-theme={branding.themePreset}
	style="--store-accent: {branding.accentColorHex};"
>
	<!-- Top Navigation Bar matching Omnix Soft Horizontal Gradient Theme (Sticky) -->
	<header
		class="sticky top-0 z-40 border-b backdrop-blur-xs transition-colors duration-200 shadow-2xs"
		style="background: linear-gradient(to right, var(--store-header-start, #D8E6FD), var(--store-header-end, #EBF2FD)); border-color: var(--store-header-border, rgba(4, 30, 73, 0.04)); color: var(--store-header-text, #041E49);"
	>
		<div class="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-2.5 sm:px-6 lg:px-8">
			<div class="flex items-center gap-3.5">
				{#if branding.logoImageHash}
					<img
						src="/api/v1/images/{branding.logoImageHash}"
						alt={branding.storeName}
						class="h-10 w-10 rounded-lg border border-stone-300 object-cover shadow-2xs"
					/>
				{/if}
				<div>
					<div class="flex flex-wrap items-center gap-2">
						<a href="/" class="text-xl font-bold tracking-tight text-[#041E49] transition hover:text-[#004BA0]">
							{branding.storeName}
						</a>
					</div>
					<p class="text-xs" style="color: var(--store-header-subtext, #415F85);">{branding.tagline}</p>
				</div>
			</div>

			<!-- Center: Integrated Clean Keyword Search Bar -->
			<div class="order-last w-full md:order-none md:w-auto md:flex-1 md:max-w-xl lg:max-w-2xl">
				<HeaderSearchBar
					onOpenAdvanced={() => advancedSearchModalOpen.set(true)}
				/>
			</div>

			<!-- Clean Top Navigation without redundant category duplication -->
			<nav class="flex flex-wrap items-center gap-1.5 text-xs font-semibold" aria-label="Main Storefront Navigation">
				<a
					href="/"
					class="rounded-lg px-3.5 py-1.5 transition {page.url.pathname === '/'
						? 'bg-white font-bold text-[#041E49] shadow-2xs border border-[#C2D6F6]'
						: 'text-[#041E49]/80 hover:bg-white/60 hover:text-[#041E49]'}"
				>
					Catalog
				</a>
				<a
					href="/about"
					class="rounded-lg px-3.5 py-1.5 transition {page.url.pathname === '/about'
						? 'bg-white font-bold text-[#041E49] shadow-2xs border border-[#C2D6F6]'
						: 'text-[#041E49]/80 hover:bg-white/60 hover:text-[#041E49]'}"
				>
					About
				</a>
				<a
					href="/contact"
					class="rounded-lg border border-[#B0C7EA] bg-white px-3.5 py-1.5 font-bold text-[#041E49] shadow-2xs transition hover:bg-[#F0F5FC]"
				>
					Contact
				</a>
			</nav>
		</div>
	</header>

	<main class="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
		{@render children()}
	</main>

	<!-- Soft Co-Branded Persistent Footer -->
	<footer class="mt-16 border-t border-stone-200 bg-stone-100/90 text-stone-600">
		<div class="mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 px-4 py-8 sm:flex-row sm:items-center sm:px-6 lg:px-8">
			<div>
				<div class="font-semibold text-stone-800">{branding.storeName}</div>
				<div class="mt-1 text-xs text-stone-500">
					{contact.locationSummary} •
					<a href="/" class="underline hover:text-stone-800">Catalog</a> •
					<a href="/about" class="underline hover:text-stone-800">About</a> •
					<a href="/terms" class="underline hover:text-stone-800">Terms &amp; Conditions</a> •
					<a href="/contact" class="underline hover:text-stone-800">Contact</a>
				</div>
			</div>

			<!-- Soft Co-Branding Attribution -->
			<OmnixBadge variant="footer" />
		</div>
	</footer>
</div>
