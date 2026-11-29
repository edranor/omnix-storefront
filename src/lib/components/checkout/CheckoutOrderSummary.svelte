<!-- Copyright (C) 2026 Robert Scott -->
<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
	import type { BundleSelectionItem } from '$lib/stores/bundleStore';
	import type { CheckoutPaymentMethod } from '$lib/utils/checkoutState';
	import { formatCurrency, formatNumismaticTitle } from '$lib/utils/numismatics';

	let {
		items,
		checkoutCurrency,
		basketSubtotal,
		shippingLabel,
		shippingAmount,
		taxAmount = 0,
		taxLabel = 'Exempt',
		orderTotal,
		meetsMinimum,
		amountNeededToMeetMinimum,
		requireTermsAck,
		termsAccepted = $bindable(false),
		submitting,
		selectedPaymentMethod,
		onRemoveItem
	}: {
		items: BundleSelectionItem[];
		checkoutCurrency: string;
		basketSubtotal: number;
		shippingLabel: string;
		shippingAmount: number;
		taxAmount?: number;
		taxLabel?: string;
		orderTotal: number;
		meetsMinimum: boolean;
		amountNeededToMeetMinimum: number;
		requireTermsAck: boolean;
		termsAccepted: boolean;
		submitting: boolean;
		selectedPaymentMethod: CheckoutPaymentMethod;
		onRemoveItem: (inventoryItemId: string) => void;
	} = $props();
</script>

<div class="sticky top-20 rounded-2xl border border-stone-200 bg-white p-6 shadow-2xs">
	<h2 class="text-sm font-bold tracking-wide text-store-header-text uppercase">
		Order Summary ({items.length} {items.length === 1 ? 'item' : 'items'})
	</h2>

	<div class="mt-4 max-h-72 divide-y divide-stone-100 overflow-y-auto pr-1 text-xs">
		{#each items as item (item.inventoryItemId)}
			<div class="flex items-center justify-between gap-2 py-2.5">
				<div class="min-w-0 flex-1">
					<div class="truncate font-semibold text-stone-800">
						{formatNumismaticTitle(item.title) || item.title}
					</div>
					{#if item.sku}
						<div class="font-mono text-[10px] text-stone-400">#{item.sku}</div>
					{/if}
				</div>
				<div class="flex items-center gap-2">
					<span class="font-mono font-bold text-stone-900">
						{formatCurrency(item.askingPrice, item.currency || checkoutCurrency)}
					</span>
					<button
						type="button"
						onclick={() => onRemoveItem(item.inventoryItemId)}
						class="text-stone-400 hover:text-red-600 cursor-pointer"
						title="Remove item"
					>
						✕
					</button>
				</div>
			</div>
		{/each}
	</div>

	<div class="mt-4 space-y-2 border-t border-stone-200 pt-4 text-xs">
		<div class="flex justify-between text-stone-600">
			<span>Items Subtotal</span>
			<span class="font-mono font-semibold">{formatCurrency(basketSubtotal, checkoutCurrency)}</span>
		</div>
		<div class="flex justify-between text-stone-600">
			<span>{shippingLabel}</span>
			<span class="font-mono font-semibold">{formatCurrency(shippingAmount, checkoutCurrency)}</span>
		</div>
		{#if taxAmount > 0}
			<div class="flex justify-between text-stone-600">
				<span>{taxLabel}</span>
				<span class="font-mono font-semibold">{formatCurrency(taxAmount, checkoutCurrency)}</span>
			</div>
		{/if}
		<div class="flex justify-between border-t border-stone-200 pt-2.5 text-sm font-bold text-store-header-text">
			<span>Total Payable</span>
			<span class="font-mono text-base">{formatCurrency(orderTotal, checkoutCurrency)}</span>
		</div>
	</div>

	{#if requireTermsAck}
		<label class="mt-4 flex cursor-pointer items-start gap-2.5 rounded-lg border border-stone-200 bg-stone-50 p-3 text-xs text-stone-700">
			<input type="checkbox" required bind:checked={termsAccepted} class="mt-0.5" />
			<span>
				I have read and agree to the
				<a href="/terms" target="_blank" class="font-semibold text-store-accent underline">Terms &amp; Conditions</a>.
			</span>
		</label>
	{/if}

	<button
		type="submit"
		disabled={submitting || !meetsMinimum}
		class="mt-5 w-full rounded-lg bg-store-accent px-5 py-3 text-sm font-bold text-white shadow-xs transition hover:bg-store-accent-dark disabled:opacity-50 cursor-pointer"
	>
		{#if submitting}
			Processing Order...
		{:else if !meetsMinimum}
			Add {formatCurrency(amountNeededToMeetMinimum, checkoutCurrency)} to reach minimum order
		{:else if selectedPaymentMethod === 'INVOICE'}
			Place Invoice Order ({formatCurrency(orderTotal, checkoutCurrency)})
		{:else}
			Proceed to Payment ({formatCurrency(orderTotal, checkoutCurrency)})
		{/if}
	</button>
</div>
