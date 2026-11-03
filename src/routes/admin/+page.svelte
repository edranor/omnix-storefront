<script lang="ts">
	import { enhance } from '$app/forms';
	import { renderMarkdown } from '$lib/utils/markdown';
	import { PRESET_PRICE_TIERS, type PriceBandConfig } from '$lib/utils/priceBands';

	let { data, form } = $props();

	type Tab = 'about' | 'terms' | 'identity' | 'pricing' | 'listings';
	let activeTab = $state<Tab>('about');

	// Local reactive state for live previews
	let aboutHeadline = $state('');
	let aboutMarkdown = $state('');
	let termsHeadline = $state('');
	let termsMarkdown = $state('');
	let shippingReturnsMarkdown = $state('');
	let storeName = $state('');
	let tagline = $state('');
	let publicEmail = $state('');
	let locationSummary = $state('');
	let enableGeneralInquiryForm = $state(true);
	let priceBands = $state<PriceBandConfig[]>([]);
	const priceBandsJson = $derived(priceBands.length > 0 ? JSON.stringify(priceBands) : '');

	function applyPreset(key: 'BUDGET' | 'STANDARD' | 'PREMIUM' | 'CLEAR') {
		if (key === 'CLEAR') {
			priceBands = [];
		} else {
			priceBands = JSON.parse(JSON.stringify(PRESET_PRICE_TIERS[key].bands));
		}
	}

	function addBand() {
		priceBands = [...priceBands, { label: '', min: null, max: null }];
	}

	function removeBand(index: number) {
		priceBands = priceBands.filter((_, i) => i !== index);
	}

	let isSaving = $state(false);

	// Admin Listings Search, Filter, and Pagination State
	let listingSearchQuery = $state('');
	let listingStatusFilter = $state('ALL');
	let listingChannelFilter = $state('ALL');
	let adminPage = $state(1);
	let adminItemsPerPage = $state(25);

	const filteredAdminListings = $derived.by(() => {
		const raw = data.listings || [];
		const q = listingSearchQuery.trim().toLowerCase();

		return raw.filter((l) => {
			if (listingStatusFilter !== 'ALL' && l.status !== listingStatusFilter) return false;
			if (listingChannelFilter !== 'ALL' && (l.targetChannel || '').toUpperCase() !== listingChannelFilter.toUpperCase()) return false;
			if (q) {
				const haystack = `${l.title} ${l.id} ${l.inventoryItemId || ''} ${l.slug || ''} ${l.categoryCode || ''}`.toLowerCase();
				if (!haystack.includes(q)) return false;
			}
			return true;
		});
	});

	$effect(() => {
		const _q = listingSearchQuery;
		const _st = listingStatusFilter;
		const _ch = listingChannelFilter;
		adminPage = 1;
	});

	const adminTotalPages = $derived(Math.max(1, Math.ceil(filteredAdminListings.length / adminItemsPerPage)));

	const paginatedAdminListings = $derived.by(() => {
		const start = (adminPage - 1) * adminItemsPerPage;
		return filteredAdminListings.slice(start, start + adminItemsPerPage);
	});

	function getAdminVisiblePages(current: number, total: number): (number | '...')[] {
		if (total <= 7) {
			return Array.from({ length: total }, (_, i) => i + 1);
		}
		if (current <= 4) {
			return [1, 2, 3, 4, 5, '...', total];
		}
		if (current >= total - 3) {
			return [1, '...', total - 4, total - 3, total - 2, total - 1, total];
		}
		return [1, '...', current - 1, current, current + 1, '...', total];
	}

	$effect(() => {
		if (data.config) {
			aboutHeadline = data.config.aboutPage.headline || '';
			aboutMarkdown = data.config.aboutPage.bodyMarkdown || '';
			termsHeadline = data.config.termsPage.headline || '';
			termsMarkdown = data.config.termsPage.termsMarkdown || '';
			shippingReturnsMarkdown = data.config.termsPage.shippingAndReturnsMarkdown || '';
			storeName = data.config.branding.storeName || '';
			tagline = data.config.branding.tagline || '';
			publicEmail = data.config.contactPage.publicEmail || '';
			locationSummary = data.config.contactPage.locationSummary || '';
			enableGeneralInquiryForm = Boolean(data.config.contactPage.enableGeneralInquiryForm);
			priceBands = data.config.priceBands ? JSON.parse(JSON.stringify(data.config.priceBands)) : [];
		}
	});
</script>

<svelte:head>
	<title>Store Administration — {data.config?.branding.storeName || 'Omnix Storefront'}</title>
</svelte:head>

<div class="mx-auto max-w-5xl py-4 sm:py-6">
	{#if !data.authenticated}
		<!-- Login Card -->
		<div class="mx-auto mt-12 max-w-md rounded-2xl border border-stone-200/90 bg-white p-6 shadow-xs sm:p-8">
			<div class="text-center">
				<h1 class="text-xl font-medium text-stone-900">Store Administration</h1>
				<p class="mt-1.5 text-xs text-stone-500">
					Enter your admin passcode or API key to update store content.
				</p>
			</div>

			{#if form?.incorrect}
				<div class="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
					{form.message || 'Incorrect passcode. Please try again.'}
				</div>
			{/if}

			<form method="POST" action="?/login" use:enhance class="mt-6 space-y-4">
				<div>
					<label for="admin-password" class="block text-xs font-medium text-stone-700">
						Admin Passcode / Key
					</label>
					<input
						id="admin-password"
						name="password"
						type="password"
						required
						placeholder="••••••••••••"
						class="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm focus:border-[#1976D2] focus:outline-none focus:ring-1 focus:ring-[#1976D2]"
					/>
				</div>

				<button
					type="submit"
					class="w-full rounded-xl bg-[#1976D2] py-2.5 text-sm font-medium text-white shadow-2xs transition hover:bg-[#1565C0]"
				>
					Sign In
				</button>

				<p class="pt-2 text-center text-xs text-stone-400">
					Default development passcode: <code class="rounded bg-stone-100 px-1 py-0.5 font-mono text-[11px] text-stone-700">admin123</code>
				</p>
			</form>
		</div>
	{:else}
		<!-- Authenticated Admin Interface -->
		<div class="space-y-6">
			<!-- Header -->
			<div class="flex flex-wrap items-center justify-between gap-4 border-b border-stone-200/80 pb-4">
				<div>
					<h1 class="text-xl font-medium text-stone-900">Store Administration</h1>
					<p class="text-xs text-stone-500">
						Manage your storefront content, About biography, and Terms &amp; Conditions.
					</p>
				</div>
				<div class="flex items-center gap-3">
					<a
						href="/"
						target="_blank"
						class="rounded-xl border border-stone-300 bg-white px-3.5 py-1.5 text-xs font-medium text-stone-700 shadow-2xs transition hover:bg-stone-50"
					>
						View Storefront ↗
					</a>
					<form method="POST" action="?/logout" use:enhance>
						<button
							type="submit"
							class="rounded-xl border border-stone-200 px-3 py-1.5 text-xs font-medium text-stone-500 transition hover:bg-stone-100 hover:text-stone-800"
						>
							Log Out
						</button>
					</form>
				</div>
			</div>

			<!-- Success Notification -->
			{#if form?.saved}
				<div class="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
					<div class="flex items-center gap-2">
						<span class="inline-block h-2 w-2 rounded-full bg-emerald-600"></span>
						<span>Changes saved successfully at {form.savedAt}!</span>
					</div>
					<div class="flex items-center gap-3">
						<a href="/about" target="_blank" class="font-medium underline hover:text-emerald-700">View About Page ↗</a>
						<a href="/terms" target="_blank" class="font-medium underline hover:text-emerald-700">View Terms ↗</a>
					</div>
				</div>
			{/if}

			<!-- Navigation Tabs -->
			<div class="flex flex-wrap gap-2 border-b border-stone-200">
				<button
					type="button"
					onclick={() => (activeTab = 'about')}
					class="border-b-2 px-4 py-2 text-sm font-medium transition {activeTab === 'about' ? 'border-[#1976D2] text-[#1976D2]' : 'border-transparent text-stone-600 hover:text-stone-900'}"
				>
					About Page
				</button>
				<button
					type="button"
					onclick={() => (activeTab = 'terms')}
					class="border-b-2 px-4 py-2 text-sm font-medium transition {activeTab === 'terms' ? 'border-[#1976D2] text-[#1976D2]' : 'border-transparent text-stone-600 hover:text-stone-900'}"
				>
					Terms and Conditions
				</button>
				<button
					type="button"
					onclick={() => (activeTab = 'identity')}
					class="border-b-2 px-4 py-2 text-sm font-medium transition {activeTab === 'identity' ? 'border-[#1976D2] text-[#1976D2]' : 'border-transparent text-stone-600 hover:text-stone-900'}"
				>
					Store Details &amp; Contact
				</button>
				<button
					type="button"
					onclick={() => (activeTab = 'pricing')}
					class="border-b-2 px-4 py-2 text-sm font-medium transition {activeTab === 'pricing' ? 'border-[#1976D2] text-[#1976D2]' : 'border-transparent text-stone-600 hover:text-stone-900'}"
				>
					Price Bands ({priceBands.length > 0 ? `${priceBands.length} custom` : 'Dynamic'})
				</button>
				<button
					type="button"
					onclick={() => (activeTab = 'listings')}
					class="border-b-2 px-4 py-2 text-sm font-medium transition {activeTab === 'listings' ? 'border-[#1976D2] text-[#1976D2]' : 'border-transparent text-stone-600 hover:text-stone-900'}"
				>
					Listings ({data.listings?.length || 0})
				</button>
			</div>

			{#if activeTab === 'listings'}
				{@const sampleListings = data.listings?.filter((l) => l.isSample) || []}
				<!-- Listings Management Section -->
				<div class="space-y-4 pt-4">
					{#if sampleListings.length > 0}
						<div class="flex flex-wrap items-center justify-between rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 gap-3">
							<div>
								<div class="font-bold text-sm">Demo / Sample Listings Detected</div>
								<div class="text-stone-600 mt-0.5">
									{sampleListings.length} initial sample listing(s) are present in Storefront. You can remove all of them in one click.
								</div>
							</div>
							<form method="POST" action="?/clearSampleListings" use:enhance>
								<button
									type="submit"
									class="rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-amber-700"
								>
									Clear All Sample Listings
								</button>
							</form>
						</div>
					{/if}

					<!-- Search & Filter Controls -->
					<div class="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-3 rounded-xl border border-stone-200">
						<div class="relative flex-1">
							<span class="absolute inset-y-0 left-3 flex items-center text-stone-400">
								<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
									<circle cx="11" cy="11" r="8"></circle>
									<line x1="21" y1="21" x2="16.65" y2="16.65"></line>
								</svg>
							</span>
							<input
								type="text"
								bind:value={listingSearchQuery}
								placeholder="Search by title, SKU, ID, or slug..."
								class="w-full rounded-lg border border-stone-300 py-1.5 pl-9 pr-3 text-xs text-stone-900 placeholder-stone-400 shadow-2xs focus:border-[#1976D2] focus:outline-hidden"
							/>
						</div>

						<div class="flex flex-wrap items-center gap-2">
							<label class="flex items-center gap-1.5 text-xs text-stone-600">
								<span>Status:</span>
								<select
									bind:value={listingStatusFilter}
									class="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs text-stone-800 shadow-2xs focus:border-[#1976D2] focus:outline-hidden"
								>
									<option value="ALL">All Statuses</option>
									<option value="ACTIVE">Active</option>
									<option value="SOLD">Sold</option>
									<option value="ENDED">Ended</option>
								</select>
							</label>

							<label class="flex items-center gap-1.5 text-xs text-stone-600">
								<span>Channel:</span>
								<select
									bind:value={listingChannelFilter}
									class="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs text-stone-800 shadow-2xs focus:border-[#1976D2] focus:outline-hidden"
								>
									<option value="ALL">All Channels</option>
									<option value="SHOWCASE">Showcase</option>
									<option value="EBAY">eBay</option>
									<option value="COLNECT">Colnect</option>
								</select>
							</label>

							{#if listingSearchQuery || listingStatusFilter !== 'ALL' || listingChannelFilter !== 'ALL'}
								<button
									type="button"
									onclick={() => {
										listingSearchQuery = '';
										listingStatusFilter = 'ALL';
										listingChannelFilter = 'ALL';
									}}
									class="rounded-lg border border-stone-300 px-2.5 py-1 text-xs font-semibold text-stone-600 hover:bg-stone-50"
								>
									Reset
								</button>
							{/if}
						</div>
					</div>

					<div class="rounded-xl border border-stone-200 overflow-hidden bg-white">
						{#if !data.listings || data.listings.length === 0}
							<div class="p-8 text-center text-sm text-stone-500">
								No listings currently published to storefront.
							</div>
						{:else if filteredAdminListings.length === 0}
							<div class="p-8 text-center text-sm text-stone-500">
								No listings match your search or filter criteria.
							</div>
						{:else}
							<div class="overflow-x-auto">
								<table class="w-full text-left text-xs">
									<thead class="border-b border-stone-200 bg-stone-50 text-stone-600">
										<tr>
											<th class="py-2.5 px-3">Item / Title</th>
											<th class="py-2.5 px-3">Category</th>
											<th class="py-2.5 px-3">Channel</th>
											<th class="py-2.5 px-3">Price</th>
											<th class="py-2.5 px-3">Status</th>
											<th class="py-2.5 px-3 text-right">Action</th>
										</tr>
									</thead>
									<tbody class="divide-y divide-stone-100">
										{#each paginatedAdminListings as listing}
											<tr class="hover:bg-stone-50/50">
												<td class="py-2.5 px-3">
													<div class="font-medium text-stone-900">
														{#if listing.slug}
															<a href="/item/{listing.slug}" target="_blank" class="hover:underline text-blue-700">
																{listing.title}
															</a>
														{:else}
															{listing.title}
														{/if}
													</div>
													<div class="text-[10px] text-stone-400 font-mono mt-0.5">
														{listing.inventoryItemId || listing.id}
														{#if listing.isSample}
															<span class="ml-1 rounded bg-amber-100 text-amber-800 px-1 py-0.2 font-sans font-medium">Sample</span>
														{/if}
													</div>
												</td>
												<td class="py-2.5 px-3 font-semibold text-stone-600">{listing.categoryCode}</td>
												<td class="py-2.5 px-3 uppercase text-stone-500">{listing.targetChannel}</td>
												<td class="py-2.5 px-3 font-mono">{listing.currency} {listing.askingPrice}</td>
												<td class="py-2.5 px-3">
													<span class="inline-block rounded px-1.5 py-0.5 text-[10px] font-medium {listing.status === 'ACTIVE' ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-100 text-stone-600'}">
														{listing.status}
													</span>
												</td>
												<td class="py-2.5 px-3 text-right">
													<form method="POST" action="?/deleteListing" use:enhance class="inline-block">
														<input type="hidden" name="id" value={listing.id} />
														<button
															type="submit"
															onclick={(e) => {
																if (!confirm(`Delete listing "${listing.title}" from Storefront?`)) {
																	e.preventDefault();
																}
															}}
															class="rounded-lg border border-red-200 px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50 transition"
														>
															Delete
														</button>
													</form>
												</td>
											</tr>
										{/each}
									</tbody>
								</table>
							</div>

							<!-- Admin Pagination Bar -->
							{#if filteredAdminListings.length > adminItemsPerPage}
								<div class="flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-stone-200 bg-stone-50 px-4 py-3 text-xs text-stone-600">
									<div class="flex items-center gap-2">
										<span>
											Showing {((adminPage - 1) * adminItemsPerPage) + 1}–{Math.min(adminPage * adminItemsPerPage, filteredAdminListings.length)} of {filteredAdminListings.length}
											{#if filteredAdminListings.length !== (data.listings?.length || 0)}
												(filtered from {data.listings?.length || 0} total)
											{/if}
										</span>
										<span>•</span>
										<label class="flex items-center gap-1.5">
											<span>Per page:</span>
											<select
												bind:value={adminItemsPerPage}
												onchange={() => (adminPage = 1)}
												class="rounded border border-stone-300 bg-white px-2 py-0.5 text-xs text-stone-700 shadow-2xs"
											>
												<option value={25}>25</option>
												<option value={50}>50</option>
												<option value={100}>100</option>
											</select>
										</label>
									</div>

									<nav class="flex items-center gap-1" aria-label="Admin Listings Pagination">
										<button
											type="button"
											onclick={() => (adminPage = Math.max(1, adminPage - 1))}
											disabled={adminPage === 1}
											class="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold text-stone-700 shadow-2xs transition hover:bg-stone-50 disabled:opacity-40 disabled:cursor-not-allowed"
										>
											‹ Prev
										</button>

										{#each getAdminVisiblePages(adminPage, adminTotalPages) as p}
											{#if p === '...'}
												<span class="px-1.5 text-stone-400">…</span>
											{:else}
												<button
													type="button"
													onclick={() => (adminPage = Number(p))}
													class="min-w-[28px] rounded-lg border px-2 py-1 text-xs font-semibold transition {adminPage === p
														? 'border-[#1976D2] bg-[#1976D2] text-white shadow-2xs'
														: 'border-stone-300 bg-white text-stone-700 hover:bg-stone-50'}"
												>
													{p}
												</button>
											{/if}
										{/each}

										<button
											type="button"
											onclick={() => (adminPage = Math.min(adminTotalPages, adminPage + 1))}
											disabled={adminPage === adminTotalPages}
											class="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold text-stone-700 shadow-2xs transition hover:bg-stone-50 disabled:opacity-40 disabled:cursor-not-allowed"
										>
											Next ›
										</button>
									</nav>
								</div>
							{/if}
						{/if}
					</div>
				</div>
			{:else}
				<!-- Editor Form -->
				<form
					method="POST"
					action="?/save"
					use:enhance={() => {
						isSaving = true;
						return async ({ update }) => {
							await update();
							isSaving = false;
						};
					}}
					class="space-y-6"
			>
				<!-- Hidden persistent fields to prevent overwriting unselected tabs -->
				<input type="hidden" name="storeName" value={storeName} />
				<input type="hidden" name="tagline" value={tagline} />
				<input type="hidden" name="aboutHeadline" value={aboutHeadline} />
				<input type="hidden" name="aboutMarkdown" value={aboutMarkdown} />
				<input type="hidden" name="termsHeadline" value={termsHeadline} />
				<input type="hidden" name="termsMarkdown" value={termsMarkdown} />
				<input type="hidden" name="shippingReturnsMarkdown" value={shippingReturnsMarkdown} />
				<input type="hidden" name="publicEmail" value={publicEmail} />
				<input type="hidden" name="locationSummary" value={locationSummary} />
				<input type="hidden" name="priceBandsJson" value={priceBandsJson} />
				{#if enableGeneralInquiryForm}
					<input type="hidden" name="enableGeneralInquiryForm" value="on" />
				{/if}

				<!-- TAB 1: ABOUT PAGE -->
				{#if activeTab === 'about'}
					<div class="grid grid-cols-1 gap-6 lg:grid-cols-12">
						<div class="space-y-4 lg:col-span-6">
							<div>
								<label for="about-headline-input" class="block text-xs font-medium text-stone-700">
									About Page Headline
								</label>
								<input
									id="about-headline-input"
									type="text"
									bind:value={aboutHeadline}
									placeholder="About Coins on a Budget"
									class="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm focus:border-[#1976D2] focus:outline-none focus:ring-1 focus:ring-[#1976D2]"
								/>
							</div>

							<div>
								<div class="flex items-center justify-between">
									<label for="about-markdown-input" class="block text-xs font-medium text-stone-700">
										About Content (Markdown)
									</label>
									<span class="text-[11px] text-stone-400">Supports standard text &amp; images</span>
								</div>
								<textarea
									id="about-markdown-input"
									rows="16"
									bind:value={aboutMarkdown}
									class="mt-1 w-full font-mono text-xs leading-relaxed rounded-xl border border-stone-300 p-3.5 focus:border-[#1976D2] focus:outline-none focus:ring-1 focus:ring-[#1976D2]"
									placeholder="Write your story, collecting philosophy, or notes here..."
								></textarea>
								<p class="mt-1 text-[11px] text-stone-500">
									Tip: To include an image, place the file in <code class="rounded bg-stone-100 px-1 py-0.5">static/</code> and write <code class="rounded bg-stone-100 px-1 py-0.5">![Caption|right](/image.jpg)</code>.
								</p>
							</div>
						</div>

						<!-- Live Preview Column -->
						<div class="lg:col-span-6">
							<div class="text-xs font-medium text-stone-500 mb-1">Live Preview</div>
							<div class="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-2xs max-h-[580px] overflow-y-auto">
								<h2 class="text-xl font-medium text-stone-900 border-b border-stone-100 pb-3">
									{aboutHeadline || 'About Headline Preview'}
								</h2>
								<div class="pt-4 text-sm text-stone-700">
									{@html renderMarkdown(aboutMarkdown)}
								</div>
							</div>
						</div>
					</div>
				{/if}

				<!-- TAB 2: TERMS AND CONDITIONS -->
				{#if activeTab === 'terms'}
					<div class="grid grid-cols-1 gap-6 lg:grid-cols-12">
						<div class="space-y-4 lg:col-span-6">
							<div>
								<label for="terms-headline-input" class="block text-xs font-medium text-stone-700">
									Terms Page Headline
								</label>
								<input
									id="terms-headline-input"
									type="text"
									bind:value={termsHeadline}
									placeholder="Terms and Conditions"
									class="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm focus:border-[#1976D2] focus:outline-none focus:ring-1 focus:ring-[#1976D2]"
								/>
							</div>

							<div>
								<div class="flex items-center justify-between">
									<label for="terms-markdown-input" class="block text-xs font-medium text-stone-700">
										Terms Clauses (Numbered 1-9)
									</label>
									<span class="text-[11px] text-stone-400">One item per line or paragraph</span>
								</div>
								<textarea
									id="terms-markdown-input"
									rows="16"
									bind:value={termsMarkdown}
									class="mt-1 w-full font-mono text-xs leading-relaxed rounded-xl border border-stone-300 p-3.5 focus:border-[#1976D2] focus:outline-none focus:ring-1 focus:ring-[#1976D2]"
									placeholder="1. All coins subject to availability..."
								></textarea>
							</div>
						</div>

						<!-- Live Preview Column -->
						<div class="lg:col-span-6">
							<div class="text-xs font-medium text-stone-500 mb-1">Live Preview</div>
							<div class="rounded-2xl border border-stone-200/90 bg-white p-5 shadow-2xs max-h-[580px] overflow-y-auto">
								<h2 class="text-xl font-medium text-stone-900 border-b border-stone-100 pb-3">
									{termsHeadline || 'Terms and Conditions'}
								</h2>
								<div class="pt-4 text-sm text-stone-700">
									{@html renderMarkdown(termsMarkdown)}
								</div>
							</div>
						</div>
					</div>
				{/if}

				<!-- TAB 3: STORE IDENTITY & CONTACT -->
				{#if activeTab === 'identity'}
					<div class="max-w-2xl space-y-4 rounded-2xl border border-stone-200/90 bg-white p-6 shadow-2xs">
						<div>
							<label for="store-name-input" class="block text-xs font-medium text-stone-700">
								Store Name
							</label>
							<input
								id="store-name-input"
								type="text"
								bind:value={storeName}
								placeholder="Coins on a Budget"
								class="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm focus:border-[#1976D2] focus:outline-none focus:ring-1 focus:ring-[#1976D2]"
							/>
						</div>

						<div>
							<label for="tagline-input" class="block text-xs font-medium text-stone-700">
								Store Tagline / Subtitle
							</label>
							<input
								id="tagline-input"
								type="text"
								bind:value={tagline}
								placeholder="Affordable British & World Coins and Stamps"
								class="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm focus:border-[#1976D2] focus:outline-none focus:ring-1 focus:ring-[#1976D2]"
							/>
						</div>

						<div>
							<label for="public-email-input" class="block text-xs font-medium text-stone-700">
								Public Contact Email
							</label>
							<input
								id="public-email-input"
								type="email"
								bind:value={publicEmail}
								placeholder="michaelbavey1805@gmail.com"
								class="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm focus:border-[#1976D2] focus:outline-none focus:ring-1 focus:ring-[#1976D2]"
							/>
						</div>

						<div>
							<label for="location-input" class="block text-xs font-medium text-stone-700">
								Location Summary
							</label>
							<input
								id="location-input"
								type="text"
								bind:value={locationSummary}
								placeholder="United Kingdom"
								class="mt-1 w-full rounded-xl border border-stone-300 px-3.5 py-2 text-sm focus:border-[#1976D2] focus:outline-none focus:ring-1 focus:ring-[#1976D2]"
							/>
						</div>

						<div class="pt-2">
							<label class="flex items-center gap-2.5 text-xs text-stone-700">
								<input
									type="checkbox"
									bind:checked={enableGeneralInquiryForm}
									class="h-4 w-4 rounded border-stone-300 text-[#1976D2] focus:ring-[#1976D2]"
								/>
								<span>Enable public inquiry message form on <a href="/contact" target="_blank" class="underline text-blue-700">/contact</a> page</span>
							</label>
						</div>
					</div>
				{/if}

				<!-- TAB 4: PRICING & BUDGET BANDS -->
				{#if activeTab === 'pricing'}
					<div class="space-y-6 max-w-3xl">
						<div class="rounded-2xl border border-stone-200/90 bg-white p-6 shadow-2xs space-y-4">
							<div>
								<h2 class="text-sm font-bold text-stone-900">Price Band Presets</h2>
								<p class="text-xs text-stone-500 mt-1">
									Configure how items are grouped by price in the catalog sidebar and quick presets. Select a standard tier preset or customize your own ranges.
								</p>
							</div>

							<!-- Standard Preset Buttons -->
							<div class="grid grid-cols-1 sm:grid-cols-4 gap-2.5 pt-1">
								<button
									type="button"
									onclick={() => applyPreset('BUDGET')}
									class="rounded-xl border border-stone-200 bg-stone-50/70 p-3 text-left transition hover:border-[#1976D2] hover:bg-blue-50/30 group"
								>
									<div class="font-bold text-xs text-stone-900 group-hover:text-[#1976D2]">Budget Collection</div>
									<div class="text-[11px] text-stone-500 mt-0.5">&lt;£1, £1-£5, £5-£20, £20+</div>
								</button>

								<button
									type="button"
									onclick={() => applyPreset('STANDARD')}
									class="rounded-xl border border-stone-200 bg-stone-50/70 p-3 text-left transition hover:border-[#1976D2] hover:bg-blue-50/30 group"
								>
									<div class="font-bold text-xs text-stone-900 group-hover:text-[#1976D2]">Mid-Tier / General</div>
									<div class="text-[11px] text-stone-500 mt-0.5">&lt;£10, £10-£25, £25-£100, £100+</div>
								</button>

								<button
									type="button"
									onclick={() => applyPreset('PREMIUM')}
									class="rounded-xl border border-stone-200 bg-stone-50/70 p-3 text-left transition hover:border-[#1976D2] hover:bg-blue-50/30 group"
								>
									<div class="font-bold text-xs text-stone-900 group-hover:text-[#1976D2]">Premium / High-End</div>
									<div class="text-[11px] text-stone-500 mt-0.5">&lt;£50, £50-£250, £250-£1k, £1k+</div>
								</button>

								<button
									type="button"
									onclick={() => applyPreset('CLEAR')}
									class="rounded-xl border border-dashed border-stone-300 bg-stone-50/40 p-3 text-left transition hover:border-stone-400 hover:bg-stone-100/60 group"
								>
									<div class="font-bold text-xs text-stone-700 group-hover:text-stone-900">Dynamic / Adaptive</div>
									<div class="text-[11px] text-stone-400 mt-0.5">Auto-calculated from inventory</div>
								</button>
							</div>
						</div>

						<!-- Custom Price Bands Table -->
						<div class="rounded-2xl border border-stone-200/90 bg-white p-6 shadow-2xs space-y-4">
							<div class="flex items-center justify-between">
								<div>
									<h2 class="text-sm font-bold text-stone-900">Configured Price Bands</h2>
									<p class="text-xs text-stone-500 mt-0.5">
										{#if priceBands.length === 0}
											No custom bands configured. Storefront uses dynamic adaptive bands based on your catalog's price range.
										{:else}
											{priceBands.length} price band(s) configured.
										{/if}
									</p>
								</div>

								<button
									type="button"
									onclick={addBand}
									class="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 shadow-2xs hover:bg-stone-50 transition"
								>
									+ Add Band
								</button>
							</div>

							{#if priceBands.length > 0}
								<div class="space-y-2 pt-1">
									<div class="grid grid-cols-12 gap-2 text-[11px] font-bold uppercase tracking-wider text-stone-500 px-1">
										<div class="col-span-5">Band Label</div>
										<div class="col-span-3">Min Price (£)</div>
										<div class="col-span-3">Max Price (£)</div>
										<div class="col-span-1 text-right">Action</div>
									</div>

									{#each priceBands as band, i}
										<div class="grid grid-cols-12 gap-2 items-center rounded-xl border border-stone-100 bg-stone-50/50 p-2">
											<div class="col-span-5">
												<input
													type="text"
													bind:value={band.label}
													placeholder="e.g. Under £10, £10 – £50"
													class="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-900 focus:border-[#1976D2] focus:outline-hidden"
												/>
											</div>
											<div class="col-span-3">
												<input
													type="number"
													step="any"
													min="0"
													bind:value={band.min}
													placeholder="No min"
													class="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-900 focus:border-[#1976D2] focus:outline-hidden"
												/>
											</div>
											<div class="col-span-3">
												<input
													type="number"
													step="any"
													min="0"
													bind:value={band.max}
													placeholder="No max"
													class="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-900 focus:border-[#1976D2] focus:outline-hidden"
												/>
											</div>
											<div class="col-span-1 text-right">
												<button
													type="button"
													onclick={() => removeBand(i)}
													class="rounded-lg p-1.5 text-stone-400 hover:bg-red-50 hover:text-red-600 transition"
													title="Remove band"
													aria-label="Remove band"
												>
													<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
														<line x1="18" y1="6" x2="6" y2="18"></line>
														<line x1="6" y1="6" x2="18" y2="18"></line>
													</svg>
												</button>
											</div>
										</div>
									{/each}
								</div>
							{/if}
						</div>
					</div>
				{/if}

				<!-- Action Bar -->
				<div class="flex items-center justify-between border-t border-stone-200/80 pt-4">
					<div class="text-xs text-stone-500">
						Changes apply immediately upon saving.
					</div>
					<button
						type="submit"
						disabled={isSaving}
						class="rounded-xl bg-[#1976D2] px-6 py-2.5 text-sm font-medium text-white shadow-2xs transition hover:bg-[#1565C0] disabled:opacity-50"
					>
						{isSaving ? 'Saving Changes...' : 'Save All Changes'}
					</button>
				</div>
			</form>
		{/if}
	</div>
	{/if}
</div>
