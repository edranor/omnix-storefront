<script lang="ts">
	import CoinViewer from '$lib/components/CoinViewer.svelte';
	import CoinLightboxModal from '$lib/components/CoinLightboxModal.svelte';
	import InquiryModal from '$lib/components/InquiryModal.svelte';
	import { getDisplayFaceValue } from '$lib/utils/numismatics';

	let { data } = $props();
	const listing = $derived(data.listing);
	const item = $derived(listing.item);
	const termsConfig = $derived(data.storefront.termsPage);

	let inquiryModalOpen = $state(false);
	let lightboxOpen = $state(false);

	function formatPrice(amount: number, curr: string): string {
		const symbols: Record<string, string> = { GBP: '£', USD: '$', EUR: '€' };
		const sym = symbols[curr] || `${curr} `;
		return `${sym}${amount.toFixed(2)}`;
	}

	const derivedTitle = $derived.by(() => {
		const parts = [
			item.countryName || item.countryCode,
			getDisplayFaceValue(item),
			item.issueYear ? String(item.issueYear) : null
		].filter(Boolean);
		return parts.length > 0 ? parts.join(' ') : item.title;
	});

	const displayNotes = $derived.by(() => {
		const raw = item.sellerNotes || item.attributes?.Notes || item.attributes?.notes;
		return raw ? String(raw) : null;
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
		href="/"
		onclick={handleBack}
		class="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 shadow-2xs transition hover:bg-stone-50 hover:text-[#1976D2]"
	>
		<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
			<line x1="19" y1="12" x2="5" y2="12"></line>
			<polyline points="12 19 5 12 12 5"></polyline>
		</svg>
		<span>Back to Catalog</span>
	</a>

	<nav class="flex flex-wrap items-center text-xs text-stone-500" aria-label="Breadcrumb navigation">
		<a href="/" class="hover:text-stone-900 hover:underline">Catalog</a>
		<span class="mx-1.5 text-stone-300">/</span>
		<a href="/?category={item.categoryCode}" class="hover:text-stone-900 hover:underline">{item.categoryCode}</a>
		{#if item.countryName || item.countryCode}
			<span class="mx-1.5 text-stone-300">/</span>
			<span>{item.countryName || item.countryCode}</span>
		{/if}
		{#if item.section || item.attributes?.section}
			<span class="mx-1.5 text-stone-300">/</span>
			<span>{item.section || item.attributes?.section}</span>
		{/if}
		<span class="mx-1.5 text-stone-300">/</span>
		<span class="text-stone-800 font-medium truncate max-w-xs sm:max-w-md">{derivedTitle}</span>
	</nav>
</div>

<div class="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
	<!-- Left Column: Specimen Image Carousel & Notes -->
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
				<span class="rounded-md border border-[#A3D4CC] bg-[#CCE8E4] px-2.5 py-0.5 text-xs font-semibold tracking-wide text-[#003355] uppercase shadow-2xs">
					{item.categoryCode}
				</span>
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
				{#if item.additionalText}
					<span class="rounded-md border border-amber-200/80 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800 shadow-2xs" title={item.additionalText}>
						{item.additionalText}
					</span>
				{/if}

				{#if listing.sku || item.sku}
					<span class="rounded-md border border-stone-300 bg-stone-100 px-2.5 py-0.5 font-mono text-xs font-semibold text-stone-700 shadow-2xs">
						SKU: {listing.sku || item.sku}
					</span>
				{/if}

				{#if listing.status === 'SOLD'}
					<span class="rounded-md bg-red-600 px-3 py-0.5 text-xs font-medium tracking-wider text-white uppercase shadow-2xs">
						SOLD
					</span>
				{:else if listing.status === 'RESERVED'}
					<span class="rounded-md bg-amber-600 px-3 py-0.5 text-xs font-medium tracking-wider text-white uppercase shadow-2xs">
						ON HOLD
					</span>
				{/if}
			</div>

			<h1 class="mt-3 text-lg font-medium text-stone-900 sm:text-xl">
				{derivedTitle}
			</h1>

			<div class="mt-4 flex items-baseline gap-3 border-y border-stone-200/60 py-3.5">
				<span class="text-2xl font-semibold text-stone-900 {listing.status === 'SOLD' ? 'line-through opacity-60' : ''}">
					{formatPrice(listing.askingPrice, listing.currency)}
				</span>
				{#if listing.sku || item.sku}
					<span class="rounded-md border border-stone-300 bg-stone-100 px-2.5 py-0.5 font-mono text-xs font-semibold text-stone-700 shadow-2xs">
						SKU: {listing.sku || item.sku}
					</span>
				{/if}

				{#if listing.status === 'SOLD'}
					<span class="text-xs font-medium text-red-700">Sold</span>
				{:else if listing.status === 'RESERVED'}
					<span class="text-xs font-medium text-amber-700">Reserved / On Hold</span>
				{:else if listing.pricing.bestOffer?.enabled}
					<span class="rounded-full bg-emerald-50 border border-emerald-200/60 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
						Best Offer Considered
					</span>
				{/if}
			</div>

			<!-- Clear Purchase Method Explanation & Transaction Action -->
			{#if listing.status === 'SOLD'}
				<div class="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-900">
					<div class="font-medium">Item Sold</div>
					<div class="mt-1 text-red-700">This 1-of-1 specimen has already been purchased and archived.</div>
				</div>
			{:else if listing.status === 'RESERVED'}
				<div class="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
					<div class="font-medium text-amber-950">Specimen on Hold</div>
					<div class="mt-1 text-amber-800 leading-relaxed">
						This specimen is currently reserved pending payment confirmation from an agreed buyer. If this hold expires or is released, it will automatically return to available status.
					</div>
				</div>
			{:else}
				<div class="mt-5 rounded-xl border border-stone-200 bg-stone-50/80 p-4 text-xs text-stone-700">
					{#if listing.targetChannel === 'ebay'}
						<div class="flex items-center gap-2 font-medium text-stone-900">
							<span class="inline-block h-2 w-2 rounded-full bg-blue-600"></span>
							<span>Purchase Method: eBay Direct Checkout</span>
						</div>
						<p class="mt-1 text-stone-600">
							This specimen is listed on eBay with buyer protection, automated currency conversion, and global tracked dispatch.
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
							Direct private transaction with the seller via bank transfer, PayPal invoice, postal cheque, or hand delivery at an upcoming fair.
						</p>
					{/if}
				</div>

				<div class="mt-4 space-y-3">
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
						<button
							type="button"
							onclick={() => (inquiryModalOpen = true)}
							class="flex w-full items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-5 py-2.5 text-sm font-medium text-stone-800 shadow-2xs transition hover:bg-stone-50 hover:border-stone-400"
						>
							<span>Ask Seller a Question</span>
						</button>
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
						<button
							type="button"
							onclick={() => (inquiryModalOpen = true)}
							class="flex w-full items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-5 py-2.5 text-sm font-medium text-stone-800 shadow-2xs transition hover:bg-stone-50 hover:border-stone-400"
						>
							<span>Ask Seller a Question</span>
						</button>
					{:else}
						<button
							type="button"
							onclick={() => (inquiryModalOpen = true)}
							class="flex w-full items-center justify-center gap-2 rounded-xl bg-[#1976D2] px-5 py-3 text-sm font-medium text-white shadow-2xs transition hover:bg-[#1565C0]"
						>
							<span>Contact Seller to Purchase</span>
							<span class="text-xs">→</span>
						</button>
					{/if}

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
						<dt class="text-stone-500">Stock Keeping Unit (SKU)</dt>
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
				{#if item.title && item.title !== derivedTitle}
					<div class="flex justify-between py-2">
						<dt class="text-stone-500">Detail Header Text</dt>
						<dd class="font-medium text-stone-800">{item.title}</dd>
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
	inventoryItemId={listing.inventoryItemId}
	itemTitle={derivedTitle}
	sku={listing.sku || item.sku}
	requireTermsAck={termsConfig.requireTermsAcknowledgementOnInquiry}
	onClose={() => (inquiryModalOpen = false)}
/>

<CoinLightboxModal
	open={lightboxOpen}
	item={item}
	askingPrice={listing.askingPrice}
	currency={listing.currency}
	status={listing.status}
	slug={listing.slug || listing.id}
	onClose={() => (lightboxOpen = false)}
/>
