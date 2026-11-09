<script lang="ts">
	import CoinViewer from '$lib/components/CoinViewer.svelte';
	import CoinLightboxModal from '$lib/components/CoinLightboxModal.svelte';
	import InquiryModal from '$lib/components/InquiryModal.svelte';
	import { formatCollectorNote, getDisplayCollectorNote, getDisplayFaceValue, formatNumismaticTitle } from '$lib/utils/numismatics';
	import { getCountryFlagUrl } from '$lib/utils/countryFlags';
	import { bundleStore, bundleCheckoutModalOpen } from '$lib/stores/bundleStore';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';

	let { data } = $props();
	const listing = $derived(data.listing);
	const item = $derived(listing.item);
	const termsConfig = $derived(data.storefront.termsPage);
	const shippingRates = $derived(data.storefront.shippingRates);
	const isInBundle = $derived($bundleStore.some((b) => b.inventoryItemId === listing.inventoryItemId));
	const bundleSubtotal = $derived(
		$bundleStore.reduce((sum, b) => sum + Number(b.askingPrice || 0), 0)
	);
	const effectivePurchaseTotal = $derived(
		isInBundle ? bundleSubtotal : bundleSubtotal + Number(listing.askingPrice || 0)
	);
	const minimumBundleValue = $derived(
		typeof shippingRates?.minimumBundleValue === 'number' && shippingRates.minimumBundleValue > 0
			? shippingRates.minimumBundleValue
			: 0
	);
	const purchaseMeetsMinimum = $derived(
		minimumBundleValue <= 0 || effectivePurchaseTotal + 0.0001 >= minimumBundleValue
	);
	const amountNeededForPurchase = $derived(
		Math.max(0, minimumBundleValue - effectivePurchaseTotal)
	);

	let inquiryModalOpen = $state(false);
	let inquiryModalMode = $state<'PURCHASE' | 'QUESTION'>('QUESTION');
	let localReservedOverride = $state(false);
	let localReservedAt = $state<string | null>(null);
	let localHoldDurationDays = $state<number | null>(null);
	let lightboxOpen = $state(false);

	const effectiveStatus = $derived(localReservedOverride ? 'RESERVED' : listing.status);
	const effectiveReservedAt = $derived(localReservedAt || listing.reservedAt || listing.updatedAt);
	const effectiveHoldDurationDays = $derived(localHoldDurationDays ?? listing.holdDurationDays ?? 7);

	function formatHoldTimeRemaining(isoTimestamp?: string | null, durationDays: number = 7): string {
		if (!isoTimestamp) return `${durationDays} days remaining`;
		const startMs = new Date(isoTimestamp).getTime();
		if (isNaN(startMs)) return `${durationDays} days remaining`;
		const expiresMs = startMs + durationDays * 24 * 60 * 60 * 1000;
		const remainingMs = Math.max(0, expiresMs - Date.now());
		if (remainingMs <= 0) return 'Expiring soon';

		const totalHours = Math.ceil(remainingMs / (60 * 60 * 1000));
		const days = Math.floor(totalHours / 24);
		const hours = totalHours % 24;

		if (days > 0) {
			if (hours === 0) {
				return `${days} ${days === 1 ? 'day' : 'days'} remaining`;
			}
			return `${days} ${days === 1 ? 'day' : 'days'}, ${hours} ${hours === 1 ? 'hour' : 'hours'} remaining`;
		}
		if (remainingMs < 60 * 60 * 1000) {
			const mins = Math.max(1, Math.ceil(remainingMs / 60_000));
			return `${mins} ${mins === 1 ? 'minute' : 'minutes'} remaining`;
		}
		return `${totalHours} ${totalHours === 1 ? 'hour' : 'hours'} remaining`;
	}

	const timeOnHoldLabel = $derived(formatHoldTimeRemaining(effectiveReservedAt, effectiveHoldDurationDays));

	async function openPurchaseModal() {
		if (!purchaseMeetsMinimum) return;
		if (!isInBundle) {
			bundleStore.add({
				inventoryItemId: listing.inventoryItemId,
				listingId: listing.id,
				slug: listing.slug,
				sku: listing.sku || item.sku,
				title: derivedTitle,
				askingPrice: listing.askingPrice,
				currency: listing.currency,
				imageHash: item.imageHashes?.[0]?.hash
			});
		}
		if (!data.customer || !data.customer.emailVerified) {
			await goto('/login?redirect=/checkout');
		} else {
			await goto('/checkout');
		}
	}

	function toggleBundleSelection() {
		bundleStore.toggle({
			inventoryItemId: listing.inventoryItemId,
			listingId: listing.id,
			slug: listing.slug,
			sku: listing.sku || item.sku,
			title: derivedTitle,
			askingPrice: listing.askingPrice,
			currency: listing.currency,
			imageHash: item.imageHashes?.[0]?.hash
		});
	}

	async function openQuestionModal() {
		if (!data.customer || !data.customer.emailVerified) {
			await goto(`/login?redirect=${encodeURIComponent(page.url.pathname)}`);
			return;
		}
		inquiryModalMode = 'QUESTION';
		inquiryModalOpen = true;
	}

	function formatPrice(amount: number, curr: string): string {
		const symbols: Record<string, string> = { GBP: '£', USD: '$', EUR: '€' };
		const sym = symbols[curr] || `${curr} `;
		return `${sym}${amount.toFixed(2)}`;
	}

	const derivedTitle = $derived.by(() => {
		const parts = [
			item.countryName || item.countryCode,
			item.issueYear ? String(item.issueYear) : null,
			getDisplayFaceValue(item)
		].filter(Boolean);
		return parts.length > 0 ? parts.join(' ') : formatNumismaticTitle(item.title, item.countryName);
	});

	const displayNotes = $derived.by(() => {
		const raw = item.additionalText || item.sellerNotes || item.attributes?.Notes || item.attributes?.notes;
		return raw ? formatCollectorNote(String(raw)) : null;
	});

	const collectorNoteBadge = $derived(getDisplayCollectorNote(item));

	const fromParam = $derived(page.url.searchParams.get('from'));

	const backTarget = $derived.by(() => {
		if (fromParam === 'new-arrivals') {
			return {
				href: '/?view=new-arrivals',
				label: 'Back to New Arrivals'
			};
		}
		const country = item.countryName || item.countryCode;
		if (country) {
			return {
				href: `/?country=${encodeURIComponent(country)}`,
				label: `Back to ${country}`
			};
		}
		return {
			href: '/',
			label: 'Back to New Arrivals'
		};
	});

	function handleBack(e: MouseEvent) {
		if (typeof window !== 'undefined' && window.history.length > 1 && document.referrer.includes(window.location.host)) {
			e.preventDefault();
			window.history.back();
		}
	}

	const jsonLdScript = $derived.by(() => {
		const schemaObj = {
			'@context': 'https://schema.org',
			'@type': 'Product',
			name: derivedTitle,
			sku: listing.inventoryItemId,
			category: item.categoryCode,
			description: displayNotes || derivedTitle,
			image: (item.imageHashes || []).map((img) => `/api/v1/images/${img.hash}`),
			offers: {
				'@type': 'Offer',
				price: listing.askingPrice.toFixed(2),
				priceCurrency: listing.currency,
				availability:
					listing.status === 'ACTIVE'
						? 'https://schema.org/InStock'
						: listing.status === 'RESERVED'
							? 'https://schema.org/PreOrder'
							: 'https://schema.org/SoldOut',
				url: listing.externalUrl || `/item/${listing.slug || listing.id}`
			}
		};
		return `<script type="application/ld+json">${JSON.stringify(schemaObj)}</` + `script>`;
	});
</script>

<svelte:head>
	<title>{derivedTitle} — {data.storefront.branding.storeName}</title>
	<meta name="description" content={displayNotes || derivedTitle} />
	{@html jsonLdScript}
</svelte:head>

<div class="mb-5 flex flex-wrap items-center justify-between gap-3">
	<a
		href={backTarget.href}
		onclick={handleBack}
		class="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 shadow-2xs transition hover:bg-stone-50 hover:text-[#1976D2]"
	>
		<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
			<line x1="19" y1="12" x2="5" y2="12"></line>
			<polyline points="12 19 5 12 12 5"></polyline>
		</svg>
		<span>{backTarget.label}</span>
	</a>

	<nav class="flex flex-wrap items-center text-xs text-stone-500" aria-label="Breadcrumb navigation">
		<a href="/" class="hover:text-stone-900 hover:underline">Catalog</a>
		{#if item.countryName || item.countryCode}
			{@const flagUrl = getCountryFlagUrl(item.countryName, item.countryCode)}
			<span class="mx-1.5 text-stone-300">/</span>
			<a href="/?country={encodeURIComponent(item.countryName || item.countryCode)}" class="inline-flex items-center gap-1.5 hover:text-stone-900 hover:underline">
				{#if flagUrl}
					<img src={flagUrl} alt="" class="h-3.5 w-5 rounded-[1px] border border-stone-200 object-cover" />
				{/if}
				<span>{item.countryName || item.countryCode}</span>
			</a>
		{/if}
		{#if item.section || item.attributes?.section}
			<span class="mx-1.5 text-stone-300">/</span>
			<a
				href="/?country={encodeURIComponent(item.countryName || item.countryCode || 'ALL')}&section={encodeURIComponent(String(item.section || item.attributes?.section))}"
				class="hover:text-stone-900 hover:underline"
			>
				{item.section || item.attributes?.section}
			</a>
		{/if}
		<span class="mx-1.5 text-stone-300">/</span>
		<span class="text-stone-800 font-medium truncate max-w-xs sm:max-w-md">{derivedTitle}</span>
	</nav>
</div>

<div class="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
	<!-- Left Column: Item Image Carousel & Notes -->
	<div class="space-y-6 lg:col-span-5">
		<CoinViewer
			images={item.imageHashes || []}
			title={derivedTitle}
			onImageClick={() => (lightboxOpen = true)}
		/>

		<!-- Notes -->
		{#if displayNotes}
			<div
				class="rounded-2xl border border-stone-200/90 bg-[#FAFAFA] p-5 shadow-xs"
				style="background-color: var(--store-card-bg, #FAFAFA);"
			>
				<h2 class="text-xs font-medium tracking-wide text-stone-500 uppercase">Notes</h2>
				<p class="mt-2 text-sm leading-relaxed text-stone-700">{displayNotes}</p>
			</div>
		{/if}
	</div>

	<!-- Right Column: Transaction CTAs & Detailed Specifications -->
	<div class="space-y-6 lg:col-span-7">
		<div
			class="rounded-2xl border border-stone-200/90 bg-[#FAFAFA] p-6 shadow-xs"
			style="background-color: var(--store-card-bg, #FAFAFA);"
		>
			<div class="flex flex-wrap items-center gap-2">
				{#if item.certification?.service && item.certification.service !== 'RAW'}
					<span class="rounded-md bg-stone-900 border border-stone-800 px-2.5 py-0.5 text-xs font-medium text-white shadow-2xs">
						{item.certification.service} {item.certification.grade}
						{#if item.certification.certNumber}
							(#{item.certification.certNumber})
						{/if}
					</span>
				{:else if item.conditionCode || item.conditionName}
					<span
						class="rounded-md bg-[#EAF8F0] border border-[#D1F0E0] px-2.5 py-0.5 text-xs font-semibold text-[#1B402D] shadow-2xs cursor-help"
						title={item.conditionName && item.conditionCode && item.conditionName !== item.conditionCode
							? `${item.conditionName} (${item.conditionCode})`
							: (item.conditionName || item.conditionCode)}
					>
						Grade: {item.conditionCode || item.conditionName}
					</span>
				{/if}
				{#if collectorNoteBadge}
					<span class="rounded-md border border-amber-200/80 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800 shadow-2xs" title={collectorNoteBadge}>
						{collectorNoteBadge}
					</span>
				{/if}

				{#if listing.sku || item.sku}
					<span class="rounded-md border border-stone-300 bg-stone-100 px-2.5 py-0.5 font-mono text-xs font-semibold text-stone-700 shadow-2xs">
						Item #{listing.sku || item.sku}
					</span>
				{/if}

				{#if effectiveStatus === 'SOLD'}
					<span class="rounded-md bg-red-600 px-3 py-0.5 text-xs font-medium tracking-wider text-white uppercase shadow-2xs">
						SOLD
					</span>
				{:else if effectiveStatus === 'RESERVED'}
					<span class="rounded-md bg-amber-600 px-3 py-0.5 text-xs font-medium tracking-wider text-white uppercase shadow-2xs">
						ON HOLD
					</span>
				{/if}
			</div>

			<h1 class="mt-3 flex items-center gap-2.5 text-lg font-medium text-stone-900 sm:text-xl">
				{#if item.countryName || item.countryCode}
					{@const titleFlagUrl = getCountryFlagUrl(item.countryName, item.countryCode)}
					{#if titleFlagUrl}
						<img src={titleFlagUrl} alt="" class="h-4.5 w-6 shrink-0 rounded-[2px] border border-stone-200 object-cover shadow-2xs" />
					{/if}
				{/if}
				<span>{derivedTitle}</span>
			</h1>

			<div class="mt-4 flex items-baseline gap-3 border-y border-stone-200/60 py-3.5">
				<span class="text-2xl font-semibold text-stone-900 {effectiveStatus === 'SOLD' ? 'line-through opacity-60' : ''}">
					{formatPrice(listing.askingPrice, listing.currency)}
				</span>

				{#if effectiveStatus === 'SOLD'}
					<span class="text-xs font-medium text-red-700">Sold</span>
				{:else if effectiveStatus !== 'RESERVED' && listing.pricing.bestOffer?.enabled}
					<span class="rounded-full bg-emerald-50 border border-emerald-200/60 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
						Best Offer Considered
					</span>
				{/if}
			</div>

			<!-- Clear Purchase Method Explanation & Transaction Action -->
			{#if effectiveStatus === 'SOLD'}
				<div class="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-900">
					<div class="font-medium">Item Sold</div>
					<div class="mt-1 text-red-700">This item has already been sold.</div>
				</div>
			{:else if effectiveStatus === 'RESERVED'}
				<div class="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
					<div class="flex flex-wrap items-center justify-between gap-2">
						<div class="font-semibold text-amber-950">Item on hold pending purchase completion</div>
						<span class="rounded bg-amber-100 px-2 py-0.5 font-medium text-amber-900">
							On hold: {timeOnHoldLabel}
						</span>
					</div>
				</div>
				<div class="mt-3">
					<button
						type="button"
						onclick={openQuestionModal}
						class="flex w-full items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-5 py-2.5 text-sm font-medium text-stone-800 shadow-2xs transition hover:bg-stone-50 hover:border-stone-400"
					>
						<span>Ask Seller a Question</span>
					</button>
				</div>
			{:else}
				<div class="mt-5 rounded-xl border border-stone-200 bg-stone-50/80 p-4 text-xs text-stone-700">
					{#if listing.targetChannel === 'ebay'}
						<div class="flex items-center gap-2 font-medium text-stone-900">
							<span class="inline-block h-2 w-2 rounded-full bg-blue-600"></span>
							<span>Purchase Method: eBay Direct Checkout</span>
						</div>
						<p class="mt-1 text-stone-600">
							This item is listed on eBay with buyer protection, automated currency conversion, and tracked dispatch.
						</p>
					{:else if listing.targetChannel === 'colnect'}
						<div class="flex items-center gap-2 font-medium text-stone-900">
							<span class="inline-block h-2 w-2 rounded-full bg-blue-700"></span>
							<span>Purchase Method: Colnect Marketplace (0% Fee P2P)</span>
						</div>
						<p class="mt-1 text-stone-600">
							Coordinated through the Colnect collector catalog platform without marketplace surcharges.
						</p>
					{:else}
						<div class="flex items-center gap-2 font-medium text-stone-900">
							<span class="inline-block h-2 w-2 rounded-full bg-emerald-600"></span>
							<span>Purchase Method: Direct Purchase</span>
						</div>
						<p class="mt-1 text-stone-600">
							Direct transaction with the seller via Cheque, Postal Order, or Bank Transfer / BACS. Submitting a purchase request places the item on hold.
						</p>
					{/if}
				</div>

				<div class="mt-4 space-y-2.5">
					{#if listing.targetChannel === 'ebay' && listing.externalUrl}
						<a
							href={listing.externalUrl}
							target="_blank"
							rel="noopener noreferrer"
							class="flex w-full items-center justify-center gap-2 rounded-xl bg-stone-900 px-5 py-3 text-center text-sm font-medium text-white shadow-2xs transition hover:bg-stone-800"
						>
							<span>Complete Purchase on eBay</span>
							<span class="text-xs opacity-80">↗</span>
						</a>
					{:else if listing.targetChannel === 'colnect' && listing.externalUrl}
						<a
							href={listing.externalUrl}
							target="_blank"
							rel="noopener noreferrer"
							class="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 py-3 text-center text-sm font-medium text-white shadow-2xs transition hover:bg-blue-800"
						>
							<span>Complete Purchase on Colnect</span>
							<span class="text-xs opacity-80">↗</span>
						</a>
					{/if}

					{#if listing.targetChannel !== 'ebay'}
						<div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
							<button
								type="button"
								onclick={toggleBundleSelection}
								class="flex w-full items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-semibold shadow-2xs transition cursor-pointer {isInBundle
									? 'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700'
									: 'border-[#1976D2] bg-[#E8F2FF] text-[#041E49] hover:bg-[#D8E6FD]'}"
							>
								<span>{isInBundle ? 'In Basket ✓ (Click to Remove)' : '+ Add to Basket'}</span>
							</button>

							<button
								type="button"
								onclick={openPurchaseModal}
								disabled={!purchaseMeetsMinimum}
								title={!purchaseMeetsMinimum
									? `Minimum order is ${formatPrice(minimumBundleValue, listing.currency)}. Add items to your basket to reach the minimum order.`
									: undefined}
								class="flex w-full items-center justify-center gap-2 rounded-xl bg-[#1976D2] px-4 py-3 text-sm font-semibold text-white shadow-2xs transition hover:bg-[#1565C0] disabled:opacity-50 disabled:cursor-not-allowed"
							>
								<span>
									{$bundleStore.length > 1 || (isInBundle && $bundleStore.length === 1)
										? `Complete Basket (${$bundleStore.length})`
										: 'Complete Direct Purchase'}
								</span>
								<span class="text-xs">→</span>
							</button>
						</div>
						{#if !purchaseMeetsMinimum}
							<p class="rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-900">
								Minimum order value is <strong>{formatPrice(minimumBundleValue, listing.currency)}</strong>.
								{#if isInBundle}
									Add <strong>{formatPrice(amountNeededForPurchase, listing.currency)}</strong> more to your basket to proceed to checkout.
								{:else}
									Click <strong>+ Add to Basket</strong> and add <strong>{formatPrice(amountNeededForPurchase, listing.currency)}</strong> more to reach the minimum order.
								{/if}
							</p>
						{/if}
					{/if}

					<button
						type="button"
						onclick={openQuestionModal}
						class="flex w-full items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-5 py-2.5 text-sm font-medium text-stone-800 shadow-2xs transition hover:bg-stone-50 hover:border-stone-400"
					>
						<span>Ask Seller a Question</span>
					</button>

					<p class="pt-1 text-center text-xs text-stone-500">
						<a href="/terms" class="font-medium text-stone-700 underline hover:text-stone-900">
							Terms &amp; Conditions and Insured Shipping Policy
						</a>
					</p>
				</div>
			{/if}
		</div>

		<!-- Details -->
		<div
			class="rounded-2xl border border-stone-200/90 bg-[#FAFAFA] p-5 shadow-xs"
			style="background-color: var(--store-card-bg, #FAFAFA);"
		>
			<h2 class="text-xs font-medium tracking-wide text-stone-500 uppercase">Details</h2>
			<dl class="mt-3 divide-y divide-stone-200/60 text-sm">
				{#if listing.sku || item.sku}
					<div class="flex justify-between py-2">
						<dt class="text-stone-500">Item Number</dt>
						<dd class="font-mono font-semibold text-stone-900">{listing.sku || item.sku}</dd>
					</div>
				{/if}
				<div class="flex justify-between py-2">
					<dt class="text-stone-500">Country</dt>
					<dd class="font-medium text-stone-800">{item.countryName || item.countryCode}</dd>
				</div>
				{#if item.section || item.attributes?.section}
					<div class="flex justify-between py-2">
						<dt class="text-stone-500">Catalog Section</dt>
						<dd class="font-medium text-stone-800">{item.section || item.attributes?.section}</dd>
					</div>
				{/if}
				{#if item.set || item.attributes?.set}
					<div class="flex justify-between py-2">
						<dt class="text-stone-500">Set / Series</dt>
						<dd class="font-medium text-stone-800">{item.set || item.attributes?.set}</dd>
					</div>
				{/if}
				{#if item.theme || item.attributes?.theme}
					<div class="flex justify-between py-2">
						<dt class="text-stone-500">Theme</dt>
						<dd class="font-medium text-stone-800">{item.theme || item.attributes?.theme}</dd>
					</div>
				{/if}
				{#if item.issueYear}
					<div class="flex justify-between py-2">
						<dt class="text-stone-500">Issue Year</dt>
						<dd class="font-medium text-stone-800">{item.issueYear}</dd>
					</div>
				{/if}
				{#if item.faceValue}
					<div class="flex justify-between py-2">
						<dt class="text-stone-500">Denomination / Face Value</dt>
						<dd class="font-medium text-stone-800">{item.faceValue}</dd>
					</div>
				{/if}
				{#if item.certification?.service}
					<div class="flex justify-between py-2">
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
					<div class="flex justify-between py-2">
						<dt class="text-stone-500">Catalog References</dt>
						<dd class="font-mono text-xs font-medium text-stone-800">
							{item.catalogReferences.map((r) => `${r.publisher} ${r.code}`).join(' • ')}
						</dd>
					</div>
				{/if}
				{#if item.title}
					<div class="flex justify-between py-2">
						<dt class="text-stone-500">Detail Header Text</dt>
						<dd class="font-medium text-stone-800">{formatNumismaticTitle(item.title, item.countryName)}</dd>
					</div>
				{/if}
				{#if item.attributes}
					{@const hiddenKeys = new Set(['images', 'image', 'original_filename', 'filename', 'grade', 'condition', 'condition_grade', 'raw_condition_grade', 'drupal_nid', 'sku', 'source', 'price', ...(displayNotes ? ['notes'] : [])])}
					{#each Object.entries(item.attributes) as [key, value]}
						{#if value !== null && value !== undefined && value !== '' && !hiddenKeys.has(key.trim().toLowerCase())}
							<div class="flex justify-between py-2">
								<dt class="capitalize text-stone-500">{key.replace(/([A-Z])/g, ' $1')}</dt>
								<dd class="font-medium text-stone-800">{value}</dd>
							</div>
						{/if}
					{/each}
				{/if}
			</dl>
		</div>
	</div>
</div>

<InquiryModal
	open={inquiryModalOpen}
	mode={inquiryModalMode}
	inventoryItemId={listing.inventoryItemId}
	itemTitle={derivedTitle}
	sku={listing.sku || item.sku}
	itemPrice={listing.askingPrice}
	currency={listing.currency}
	{shippingRates}
	requireTermsAck={termsConfig.requireTermsAcknowledgementOnInquiry}
	bundleItems={inquiryModalMode === 'PURCHASE' ? $bundleStore : undefined}
	onRemoveBundleItem={(invId) => bundleStore.remove(invId)}
	onClose={() => (inquiryModalOpen = false)}
	onReserved={(reservedAt, holdDurationDays) => {
		localReservedOverride = true;
		localReservedAt = reservedAt;
		localHoldDurationDays = holdDurationDays;
		bundleStore.clear();
	}}
/>

<CoinLightboxModal
	open={lightboxOpen}
	item={item}
	askingPrice={listing.askingPrice}
	currency={listing.currency}
	status={effectiveStatus}
	slug={listing.slug || listing.id}
	onClose={() => (lightboxOpen = false)}
/>
