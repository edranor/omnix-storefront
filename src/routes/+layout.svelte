<!-- Copyright (C) 2026 Robert Scott -->
<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { invalidateAll } from '$app/navigation';
	import OmnixBadge from '$lib/components/OmnixBadge.svelte';
	import HeaderSearchBar from '$lib/components/HeaderSearchBar.svelte';
	import InquiryModal from '$lib/components/InquiryModal.svelte';
	import StickyBasketBar from '$lib/components/StickyBasketBar.svelte';
	import { advancedSearchModalOpen } from '$lib/stores/uiState';
	import { bundleStore, bundleCheckoutModalOpen } from '$lib/stores/bundleStore';
	import { normalizeAnnouncementStyle, sanitizeAnnouncementLinkUrl } from '$lib/utils/announcement';

	let { data, children } = $props();
	const branding = $derived(data.storefront.branding);
	const announcement = $derived(data.storefront.announcement ?? null);
	const termsConfig = $derived(data.storefront.termsPage);
	const shippingRates = $derived(data.storefront.shippingRates);

	const ANNOUNCEMENT_DISMISS_STORAGE_KEY = 'omnix_dismissed_announcement';
	let dismissedAnnouncementKey = $state<string | null>(null);
	onMount(() => {
		try {
			dismissedAnnouncementKey = window.sessionStorage.getItem(ANNOUNCEMENT_DISMISS_STORAGE_KEY);
		} catch {
			// Ignore storage access errors in restricted browsers
		}
	});
	function dismissAnnouncement(key: string) {
		dismissedAnnouncementKey = key;
		if (typeof window !== 'undefined') {
			try {
				window.sessionStorage.setItem(ANNOUNCEMENT_DISMISS_STORAGE_KEY, key);
			} catch {
				// Ignore storage access errors in restricted browsers
			}
		}
	}
	const activeAnnouncement = $derived.by(() => {
		if (!announcement || !announcement.enabled) return null;
		const msg = announcement.message?.trim();
		if (!msg) return null;
		const style = normalizeAnnouncementStyle(announcement.style);
		const safeLinkUrl = sanitizeAnnouncementLinkUrl(announcement.linkUrl);
		const key = `${style}:${msg}:${safeLinkUrl || ''}`;
		if (dismissedAnnouncementKey === key) return null;
		return {
			key,
			message: msg,
			style,
			linkLabel: safeLinkUrl ? (announcement.linkLabel?.trim() || 'Learn more') : null,
			linkUrl: safeLinkUrl,
			isExternal: safeLinkUrl ? /^https?:\/\//i.test(safeLinkUrl) : false
		};
	});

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

	const isBasketOrCheckoutPage = $derived(
		page.url.pathname === '/basket' ||
		page.url.pathname.startsWith('/checkout') ||
		page.url.pathname.startsWith('/login')
	);

	let wasInCheckoutRoute = false;
	$effect(() => {
		const inCheckoutRoute = page.url.pathname.startsWith('/checkout');
		if (wasInCheckoutRoute && !inCheckoutRoute && typeof window !== 'undefined') {
			fetch('/api/checkout/presence', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ itemCount: 0, active: false }),
				keepalive: true
			}).catch(() => {});
		}
		wasInCheckoutRoute = inCheckoutRoute;
	});

	$effect(() => {
		const customer = data.customer;
		if (!customer || typeof window === 'undefined') return;

		const tabId =
			typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
				? crypto.randomUUID()
				: Math.random().toString(36).slice(2);

		const sendPresence = (active: boolean) => {
			const payload = JSON.stringify({ active, tabId });
			if (!active && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
				const blob = new Blob([payload], { type: 'application/json' });
				navigator.sendBeacon('/api/auth/presence', blob);
				return;
			}
			fetch('/api/auth/presence', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: payload,
				keepalive: true
			}).catch(() => {});
		};

		sendPresence(true);
		const heartbeat = setInterval(() => sendPresence(true), 25_000);
		const handlePageHide = () => sendPresence(false);
		const handleFocusOrVisible = () => {
			if (document.visibilityState === 'visible') {
				sendPresence(true);
			}
		};
		window.addEventListener('pagehide', handlePageHide);
		window.addEventListener('beforeunload', handlePageHide);
		window.addEventListener('focus', handleFocusOrVisible);
		document.addEventListener('visibilitychange', handleFocusOrVisible);

		return () => {
			clearInterval(heartbeat);
			window.removeEventListener('pagehide', handlePageHide);
			window.removeEventListener('beforeunload', handlePageHide);
			window.removeEventListener('focus', handleFocusOrVisible);
			document.removeEventListener('visibilitychange', handleFocusOrVisible);
		};
	});

	const PRESET_DEFAULT_ACCENTS: Record<string, string[]> = {
		OMNIX_CLASSIC: ['#1976D2', '#041E49'],
		DARK_VELVET: ['#1B4D3E', '#2E7D32'],
		ROYAL_GOLD: ['#8B0000', '#DAA520'],
		HERITAGE_GOLD: ['#B45309', '#78350F'],
		ROYAL_NAVY: ['#1D4ED8', '#1E3A8A'],
		PHILATELIC_CRIMSON: ['#9F1239', '#881337'],
		SLATE_MODERN: ['#334155', '#1E3A8A', '#64748B'],
		MODERN_SLATE: ['#334155', '#1E293B', '#64748B']
	};

	const HEX_COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

	const customAccentStyle = $derived.by(() => {
		const rawHex = (branding.accentColorHex || '').trim();
		if (!rawHex || !HEX_COLOR_RE.test(rawHex)) return '';
		const upperHex = rawHex.toUpperCase();
		const presetDefaults = PRESET_DEFAULT_ACCENTS[branding.themePreset] || [];
		if (presetDefaults.includes(upperHex)) {
			return '';
		}
		return `--store-accent: ${rawHex}; --color-store-accent: ${rawHex};`;
	});
</script>

<svelte:head>
	<meta name="generator" content="Omnix Storefront" />
	<meta property="og:site_name" content="{branding.storeName} — Omnix Storefront" />
	<link rel="icon" type="image/svg+xml" href="/omnix-logo.svg" />
</svelte:head>

<div
	class="flex min-h-screen flex-col bg-store-container text-stone-900 transition-colors duration-200"
	data-theme={branding.themePreset}
	style={customAccentStyle}
>
	{#if activeAnnouncement}
		{@const bannerClasses =
			activeAnnouncement.style === 'PROMO'
				? 'bg-amber-100 text-amber-950 border-amber-300'
				: activeAnnouncement.style === 'NOTICE'
					? 'bg-rose-100 text-rose-950 border-rose-300'
					: 'bg-store-accent text-white border-black/10'}
		<div
			role="region"
			aria-label="Store announcement"
			class="border-b px-4 py-2 text-xs font-medium sm:px-6 {bannerClasses}"
		>
			<div class="mx-auto flex max-w-7xl items-center justify-between gap-3">
				<div class="flex flex-1 flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-center">
					<span>{activeAnnouncement.message}</span>
					{#if activeAnnouncement.linkUrl && activeAnnouncement.linkLabel}
						<a
							href={activeAnnouncement.linkUrl}
							target={activeAnnouncement.isExternal ? '_blank' : undefined}
							rel={activeAnnouncement.isExternal ? 'noopener noreferrer' : undefined}
							class="font-bold underline underline-offset-2 hover:opacity-80"
						>
							{activeAnnouncement.linkLabel}
						</a>
					{/if}
				</div>
				<button
					type="button"
					aria-label="Dismiss announcement"
					onclick={() => dismissAnnouncement(activeAnnouncement.key)}
					class="shrink-0 rounded p-0.5 opacity-75 transition hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"
				>
					<span aria-hidden="true">✕</span>
				</button>
			</div>
		</div>
	{/if}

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
						<a href="/" class="text-xl font-bold tracking-tight text-store-header-text transition hover:text-store-accent-dark">
							{branding.storeName}
						</a>
					</div>
					<p class="text-xs text-store-header-subtext">{branding.tagline}</p>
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
						? 'bg-white font-bold text-store-header-text shadow-2xs border border-store-chip-border'
						: 'text-store-header-text/80 hover:bg-white/60 hover:text-store-header-text'}"
				>
					Catalog
				</a>
				<a
					href="/about"
					class="rounded-lg px-3.5 py-1.5 transition {page.url.pathname === '/about'
						? 'bg-white font-bold text-store-header-text shadow-2xs border border-store-chip-border'
						: 'text-store-header-text/80 hover:bg-white/60 hover:text-store-header-text'}"
				>
					About
				</a>
				<a
					href="/contact"
					class="rounded-lg px-3.5 py-1.5 transition {page.url.pathname === '/contact'
						? 'bg-white font-bold text-store-header-text shadow-2xs border border-store-chip-border'
						: 'text-store-header-text/80 hover:bg-white/60 hover:text-store-header-text'}"
				>
					Contact
				</a>
				{#if $bundleStore.length > 0}
					<a
						href="/basket"
						class="inline-flex items-center gap-1.5 rounded-lg border border-store-header-text bg-store-header-text px-3.5 py-1.5 font-bold text-white shadow-2xs transition hover:bg-store-accent-dark {page.url.pathname === '/basket' || page.url.pathname === '/checkout'
							? 'ring-2 ring-store-accent-dark'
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
						class="inline-flex items-center gap-1.5 rounded-lg border border-store-chip-border bg-white px-3.5 py-1.5 font-bold text-store-header-text shadow-2xs transition hover:bg-store-surface-tint"
					>
						<span>Account ({data.customer.name.split(' ')[0]})</span>
						{#if !data.customer.emailVerified}
							<span class="h-2 w-2 rounded-full bg-amber-500" title="Email verification required"></span>
						{/if}
					</a>
				{:else}
					<a
						href="/login"
						class="rounded-lg border border-store-chip-border bg-white px-3.5 py-1.5 font-bold text-store-header-text shadow-2xs transition hover:bg-store-surface-tint"
					>
						Sign In / Register
					</a>
				{/if}
			</nav>
		</div>
	</header>

	<main class="mx-auto w-full max-w-7xl flex-1 px-4 py-3 sm:px-6 sm:py-3.5 lg:px-8">
		{@render children()}
	</main>

	<!-- Soft Co-Branded Persistent Footer -->
	<footer class="mt-3 border-t border-stone-200 bg-stone-100/90 text-stone-600">
		<div class="mx-auto flex max-w-7xl flex-col items-start justify-between gap-3 px-4 py-2.5 sm:flex-row sm:items-center sm:px-6 sm:py-3 lg:px-8">
			<div>
				<div class="font-semibold text-stone-800">{branding.storeName}</div>
				<div class="mt-1 text-xs text-stone-500">
					<a href="/" class="underline hover:text-stone-800">Catalog</a> •
					<a href="/about" class="underline hover:text-stone-800">About</a> •
					<a href="/terms" class="underline hover:text-stone-800">Terms &amp; Conditions</a> •
					<a href="/privacy" class="underline hover:text-stone-800">Privacy Policy</a> •
					<a href="/contact" class="underline hover:text-stone-800">Contact</a>
				</div>
			</div>

			<!-- Soft Co-Branding Attribution -->
			<OmnixBadge variant="footer" />
		</div>
	</footer>

	{#if !isBasketOrCheckoutPage}
		<StickyBasketBar
			itemCount={$bundleStore.length}
			subtotal={bundleSubtotal}
			currency={$bundleStore[0]?.currency || 'GBP'}
			{minimumBundleValue}
			{bundleMeetsMinimum}
			isLoggedIn={Boolean(data.customer && data.customer.emailVerified)}
			onClear={() => bundleStore.clear()}
		/>
	{/if}

	<InquiryModal
		open={$bundleCheckoutModalOpen}
		mode="PURCHASE"
		inventoryItemId={$bundleStore[0]?.inventoryItemId || ''}
		itemTitle={$bundleStore[0]?.title || 'Selected Basket'}
		sku={$bundleStore[0]?.sku}
		itemPrice={bundleSubtotal}
		currency={$bundleStore[0]?.currency || 'GBP'}
		customer={data.customer}
		{shippingRates}
		requireTermsAck={termsConfig?.requireTermsAcknowledgementOnInquiry ?? true}
		bundleItems={$bundleStore}
		onRemoveBundleItem={(invId: string) => bundleStore.remove(invId)}
		onClose={() => bundleCheckoutModalOpen.set(false)}
		onReserved={() => {
			bundleStore.clear();
			invalidateAll();
		}}
	/>
</div>
