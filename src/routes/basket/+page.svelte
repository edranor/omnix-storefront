<!-- Copyright (C) 2026 Robert Scott -->
<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
	import { bundleStore } from '$lib/stores/bundleStore';
	import { formatNumismaticTitle } from '$lib/utils/numismatics';

	let { data } = $props();
	const branding = $derived(data.storefront.branding);
	const shippingRates = $derived(data.storefront.shippingRates);

	const basketSubtotal = $derived(
		$bundleStore.reduce((sum, item) => sum + Number(item.askingPrice || 0), 0)
	);
	const minimumBundleValue = $derived(Number(shippingRates?.minimumBundleValue ?? 0));
	const meetsMinimum = $derived(
		minimumBundleValue <= 0 || basketSubtotal + 0.001 >= minimumBundleValue
	);
	const amountNeededToMeetMinimum = $derived(Math.max(0, minimumBundleValue - basketSubtotal));
	const currencySymbol = $derived($bundleStore[0]?.currency === 'USD' ? '$' : $bundleStore[0]?.currency === 'EUR' ? '€' : '£');

	function formatCurrency(amount: number): string {
		return `${currencySymbol}${amount.toFixed(2)}`;
	}
</script>

<svelte:head>
	<title>Shopping Basket — {branding.storeName}</title>
</svelte:head>

<div class="mx-auto max-w-5xl">
	<div class="mb-6 flex flex-wrap items-center justify-between gap-4">
		<div>
			<h1 class="text-2xl font-bold tracking-tight text-store-header-text">Shopping Basket</h1>
			<p class="mt-1 text-xs text-stone-500">
				Review items in your basket before proceeding to checkout.
			</p>
		</div>

		{#if $bundleStore.length > 0}
			<button
				type="button"
				onclick={() => bundleStore.clear()}
				class="rounded-lg border border-stone-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-stone-600 transition hover:bg-stone-100 hover:text-stone-900 cursor-pointer"
			>
				Clear Basket
			</button>
		{/if}
	</div>

	{#if $bundleStore.length === 0}
		<div class="rounded-2xl border border-stone-200 bg-white p-12 text-center shadow-2xs">
			<div class="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-stone-100 text-stone-400">
				<svg class="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
					<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z" />
				</svg>
			</div>
			<h2 class="mt-4 text-lg font-bold text-store-header-text">Your basket is empty</h2>
			<p class="mt-2 text-xs text-stone-500">
				Explore our catalog of coins and collectibles to add items to your basket.
			</p>
			<a
				href="/"
				class="mt-6 inline-block rounded-lg bg-store-accent px-5 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-store-accent-dark"
			>
				Browse Catalog
			</a>
		</div>
	{:else}
		<div class="grid grid-cols-1 gap-8 lg:grid-cols-12">
			<!-- Basket Items List -->
			<div class="lg:col-span-8">
				<div class="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-2xs">
					<div class="border-b border-stone-200 bg-stone-50/75 px-6 py-3.5 text-xs font-bold tracking-wide text-stone-600 uppercase">
						Items ({$bundleStore.length} {$bundleStore.length === 1 ? 'item' : 'items'})
					</div>

					<div class="divide-y divide-stone-100">
						{#each $bundleStore as item (item.inventoryItemId)}
							<div class="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
								<div class="flex items-center gap-4 min-w-0 flex-1">
									{#if item.imageHash}
										<img
											src="/api/v1/images/{item.imageHash}"
											alt={item.title}
											class="h-16 w-16 shrink-0 rounded-lg border border-stone-200 object-cover bg-stone-50"
										/>
									{:else}
										<div class="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg border border-stone-200 bg-stone-100 text-stone-400">
											<svg class="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
												<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
											</svg>
										</div>
									{/if}

									<div class="min-w-0 flex-1">
										<a
											href="/item/{item.slug || item.listingId || item.inventoryItemId}"
											class="text-sm font-semibold text-stone-900 transition hover:text-store-accent line-clamp-2"
										>
											{formatNumismaticTitle(item.title) || item.title}
										</a>
										{#if item.sku}
											<div class="mt-0.5 font-mono text-[11px] text-stone-400">
												SKU: #{item.sku}
											</div>
										{/if}
									</div>
								</div>

								<div class="flex items-center justify-between sm:justify-end gap-6 sm:pl-4 border-t border-stone-100 pt-3 sm:border-t-0 sm:pt-0">
									<div class="text-right">
										<div class="font-mono text-base font-bold text-stone-900">
											{formatCurrency(Number(item.askingPrice))}
										</div>
									</div>

									<button
										type="button"
										onclick={() => bundleStore.remove(item.inventoryItemId)}
										class="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs font-medium text-stone-600 transition hover:border-red-300 hover:bg-red-50 hover:text-red-700 cursor-pointer"
										title="Remove item from basket"
									>
										<svg class="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
											<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
										</svg>
										<span>Remove</span>
									</button>
								</div>
							</div>
						{/each}
					</div>
				</div>

				<div class="mt-4 flex items-center justify-between text-xs text-stone-500">
					<a href="/" class="inline-flex items-center gap-1 font-semibold text-store-accent hover:underline">
						← Continue Shopping
					</a>
				</div>
			</div>

			<!-- Basket Summary -->
			<div class="lg:col-span-4">
				<div class="sticky top-20 rounded-2xl border border-stone-200 bg-white p-6 shadow-2xs">
					<h2 class="text-sm font-bold tracking-wide text-store-header-text uppercase">
						Order Summary
					</h2>

					<div class="mt-4 space-y-3 text-xs">
						<div class="flex justify-between text-stone-600">
							<span>Items Subtotal</span>
							<span class="font-mono font-semibold text-stone-900">{formatCurrency(basketSubtotal)}</span>
						</div>

						<div class="flex justify-between text-stone-500 text-[11px]">
							<span>Postage &amp; Packaging</span>
							<span>Calculated at checkout</span>
						</div>

						{#if minimumBundleValue > 0}
							<div class="border-t border-stone-100 pt-3">
								{#if meetsMinimum}
									<div class="rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-xs font-semibold text-emerald-800">
										✓ Minimum order ({formatCurrency(minimumBundleValue)}) met
									</div>
								{:else}
									<div class="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
										Add <strong>{formatCurrency(amountNeededToMeetMinimum)}</strong> more to reach the <strong>{formatCurrency(minimumBundleValue)}</strong> minimum order amount.
									</div>
								{/if}
							</div>
						{/if}

						<div class="flex justify-between border-t border-stone-200 pt-3 text-sm font-bold text-store-header-text">
							<span>Subtotal</span>
							<span class="font-mono text-base">{formatCurrency(basketSubtotal)}</span>
						</div>
					</div>

					{#if meetsMinimum}
						<a
							href={data.customer && data.customer.emailVerified ? '/checkout' : '/login?redirect=/checkout'}
							class="mt-6 flex w-full items-center justify-center gap-2 rounded-lg bg-store-accent px-5 py-3 text-sm font-bold text-white shadow-xs transition hover:bg-store-accent-dark"
						>
							<span>
								Proceed to Checkout ({formatCurrency(basketSubtotal)}) →
							</span>
						</a>
					{:else}
						<button
							type="button"
							disabled
							aria-disabled="true"
							class="mt-6 flex w-full items-center justify-center gap-2 rounded-lg bg-store-accent px-5 py-3 text-sm font-bold text-white shadow-xs opacity-50 cursor-not-allowed"
						>
							<span>
								Add {formatCurrency(amountNeededToMeetMinimum)} to reach minimum
							</span>
						</button>
					{/if}

					<div class="mt-4 text-center text-[11px] text-stone-400">
						Insured postage options and delivery address entered on next step.
					</div>
				</div>
			</div>
		</div>
	{/if}
</div>
