<script lang="ts">
	import '../app.css';
	import { page } from '$app/state';
	import { invalidateAll } from '$app/navigation';
	import OmnixBadge from '$lib/components/OmnixBadge.svelte';
	import OmnixLogo from '$lib/components/OmnixLogo.svelte';
	import HeaderSearchBar from '$lib/components/HeaderSearchBar.svelte';
	import InquiryModal from '$lib/components/InquiryModal.svelte';
	import { advancedSearchModalOpen } from '$lib/stores/uiState';
	import { bundleStore, bundleCheckoutModalOpen } from '$lib/stores/bundleStore';

	let { data, children } = $props();
	const branding = $derived(data.storefront.branding);
	const contact = $derived(data.storefront.contactPage);
	const termsConfig = $derived(data.storefront.termsPage);
	const shippingRates = $derived(data.storefront.shippingRates);
	const categories = $derived(data.categories || []);
	const countries = $derived(data.countries || []);

	const bundleSubtotal = $derived(
		$bundleStore.reduce((sum, item) => sum + Number(item.askingPrice || 0), 0)
	);
	const minimumBundleValue = $derived(
		typeof shippingRates?.minimumBundleValue === 'number' && shippingRates.minimumBundleValue > 0
			? shippingRates.minimumBundleValue
			: 0
	);
	const bundleMeetsMinimum = $derived(
		minimumBundleValue <= 0 || bundleSubtotal + 0.0001 >= minimumBundleValue
	);

	function formatCurrency(amount: number, curr: string = 'GBP'): string {
		const symbols: Record<string, string> = { GBP: '£', USD: '$', EUR: '€' };
		const sym = symbols[curr] || `${curr} `;
		return `${sym}${amount.toFixed(2)}`;
	}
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
					class="rounded-lg px-3.5 py-1.5 transition {page.url.pathname === '/contact'
						? 'bg-white font-bold text-[#041E49] shadow-2xs border border-[#C2D6F6]'
						: 'text-[#041E49]/80 hover:bg-white/60 hover:text-[#041E49]'}"
				>
					Contact
				</a>
				{#if $bundleStore.length > 0}
					<a
						href="/basket"
						class="inline-flex items-center gap-1.5 rounded-lg border border-[#041E49] bg-[#041E49] px-3.5 py-1.5 font-bold text-white shadow-2xs transition hover:bg-[#004BA0] {page.url.pathname === '/basket' || page.url.pathname === '/checkout'
							? 'ring-2 ring-[#004BA0]'
							: ''}"
					>
						<svg class="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
							<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z" />
						</svg>
						<span>Basket ({$bundleStore.length})</span>
					</a>
				{/if}
				{#if data.customer}
					<a
						href="/account"
						class="inline-flex items-center gap-1.5 rounded-lg border border-[#B0C7EA] bg-white px-3.5 py-1.5 font-bold text-[#041E49] shadow-2xs transition hover:bg-[#F0F5FC]"
					>
						<span>Account ({data.customer.name.split(' ')[0]})</span>
						{#if !data.customer.emailVerified}
							<span class="h-2 w-2 rounded-full bg-amber-500" title="Email verification required"></span>
						{/if}
					</a>
				{:else}
					<a
						href="/login"
						class="rounded-lg border border-[#B0C7EA] bg-white px-3.5 py-1.5 font-bold text-[#041E49] shadow-2xs transition hover:bg-[#F0F5FC]"
					>
						Sign In / Register
					</a>
				{/if}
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

	{#if $bundleStore.length > 0}
		<div class="sticky bottom-0 z-40 border-t border-[#B0C7EA] bg-white/95 px-4 py-3 shadow-2xl backdrop-blur-xs">
			<div class="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 sm:px-2">
				<div class="flex flex-wrap items-center gap-3">
					<span class="inline-flex items-center gap-1.5 rounded-full bg-[#041E49] px-3 py-1 text-xs font-bold text-white">
						<span>Basket: {$bundleStore.length} {$bundleStore.length === 1 ? 'item' : 'items'}</span>
					</span>
					<span class="text-sm font-bold text-[#041E49]">
						Subtotal: <span class="font-mono">{formatCurrency(bundleSubtotal, $bundleStore[0]?.currency || 'GBP')}</span>
					</span>
					{#if minimumBundleValue > 0}
						{#if bundleMeetsMinimum}
							<span class="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
								Minimum order ({formatCurrency(minimumBundleValue)}) met ✓
							</span>
						{:else}
							<span class="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-900">
								Add <strong>{formatCurrency(Math.max(0, minimumBundleValue - bundleSubtotal))}</strong> more to reach {formatCurrency(minimumBundleValue)} minimum order
							</span>
						{/if}
					{/if}
				</div>

				<div class="flex items-center gap-2">
					<a
						href="/basket"
						class="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 transition hover:bg-stone-100 hover:text-stone-900"
					>
						View Basket
					</a>
					<button
						type="button"
						onclick={() => bundleStore.clear()}
						class="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-600 transition hover:bg-stone-100 hover:text-stone-900 cursor-pointer"
					>
						Clear Basket
					</button>
					{#if bundleMeetsMinimum}
						<a
							href={data.customer && data.customer.emailVerified ? '/checkout' : '/login?redirect=/checkout'}
							class="rounded-lg bg-[#1976D2] px-4 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-[#1565C0]"
						>
							Proceed to Checkout ({formatCurrency(bundleSubtotal)}) →
						</a>
					{:else}
						<button
							type="button"
							disabled
							aria-disabled="true"
							title="Add {formatCurrency(Math.max(0, minimumBundleValue - bundleSubtotal))} more to reach {formatCurrency(minimumBundleValue)} minimum order"
							class="rounded-lg bg-[#1976D2] px-4 py-1.5 text-xs font-bold text-white shadow-2xs opacity-50 cursor-not-allowed"
						>
							Proceed to Checkout ({formatCurrency(bundleSubtotal)}) →
						</button>
					{/if}
				</div>
			</div>
		</div>
	{/if}

	<InquiryModal
		open={$bundleCheckoutModalOpen}
		mode="PURCHASE"
		inventoryItemId={$bundleStore[0]?.inventoryItemId || ''}
		itemTitle={$bundleStore[0]?.title || 'Selected Basket'}
		sku={$bundleStore[0]?.sku}
		itemPrice={bundleSubtotal}
		currency={$bundleStore[0]?.currency || 'GBP'}
		{shippingRates}
		requireTermsAck={termsConfig?.requireTermsAcknowledgementOnInquiry ?? true}
		bundleItems={$bundleStore}
		onRemoveBundleItem={(invId) => bundleStore.remove(invId)}
		onClose={() => bundleCheckoutModalOpen.set(false)}
		onReserved={() => {
			bundleStore.clear();
			invalidateAll();
		}}
	/>
</div>
