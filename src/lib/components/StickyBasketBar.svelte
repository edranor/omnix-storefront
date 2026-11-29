<!-- Copyright (C) 2026 Robert Scott -->
<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
	import { formatCurrency } from '$lib/utils/numismatics';

	interface Props {
		itemCount: number;
		subtotal: number;
		currency?: string;
		minimumBundleValue?: number;
		bundleMeetsMinimum?: boolean;
		isLoggedIn?: boolean;
		onClear: () => void;
	}

	let {
		itemCount,
		subtotal,
		currency = 'GBP',
		minimumBundleValue = 0,
		bundleMeetsMinimum = true,
		isLoggedIn = false,
		onClear
	}: Props = $props();

	let confirmClear = $state(false);

	function handleClearClick() {
		if (confirmClear) {
			onClear();
			confirmClear = false;
		} else {
			confirmClear = true;
			setTimeout(() => {
				confirmClear = false;
			}, 3000);
		}
	}
</script>

{#if itemCount > 0}
	<div class="sticky bottom-0 z-40 border-t border-store-chip-border bg-white/95 px-4 py-3 shadow-2xl backdrop-blur-xs">
		<div class="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 sm:px-2">
			<div class="flex flex-wrap items-center gap-3">
				<span class="inline-flex items-center gap-1.5 rounded-full bg-store-header-text px-3 py-1 text-xs font-bold text-white">
					<span>Basket: {itemCount} {itemCount === 1 ? 'item' : 'items'}</span>
				</span>
				<span class="text-sm font-bold text-store-header-text">
					Subtotal: <span class="font-mono">{formatCurrency(subtotal, currency)}</span>
				</span>
				{#if minimumBundleValue > 0}
					{#if bundleMeetsMinimum}
						<span class="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
							Minimum order ({formatCurrency(minimumBundleValue, currency)}) met ✓
						</span>
					{:else}
						<span class="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-900">
							Add <strong>{formatCurrency(Math.max(0, minimumBundleValue - subtotal), currency)}</strong> more to reach {formatCurrency(minimumBundleValue, currency)} minimum order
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
					onclick={handleClearClick}
					class="rounded-lg border {confirmClear ? 'border-red-400 bg-red-50 text-red-700' : 'border-stone-300 bg-white text-stone-600'} px-3 py-1.5 text-xs font-semibold transition hover:bg-stone-100 cursor-pointer"
					title={confirmClear ? 'Click again to confirm clear basket' : 'Clear all items from basket'}
				>
					{confirmClear ? 'Confirm Clear?' : 'Clear Basket'}
				</button>
				{#if bundleMeetsMinimum}
					<a
						href={isLoggedIn ? '/checkout' : '/login?redirect=/checkout'}
						class="rounded-lg bg-store-accent px-4 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-store-accent-dark"
					>
						Proceed to Checkout ({formatCurrency(subtotal, currency)}) →
					</a>
				{:else}
					<button
						type="button"
						disabled
						aria-disabled="true"
						title="Add {formatCurrency(Math.max(0, minimumBundleValue - subtotal), currency)} more to reach {formatCurrency(minimumBundleValue, currency)} minimum order"
						class="rounded-lg bg-store-accent px-4 py-1.5 text-xs font-bold text-white shadow-2xs opacity-50 cursor-not-allowed"
					>
						Proceed to Checkout ({formatCurrency(subtotal, currency)}) →
					</button>
				{/if}
			</div>
		</div>
	</div>
{/if}
