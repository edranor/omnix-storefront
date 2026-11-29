<!-- Copyright (C) 2026 Robert Scott -->
<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
	import { formatCurrency } from '$lib/utils/numismatics';

	interface CompletedOrder {
		id: string;
		orderNumber: string;
		status: string;
		paymentMethod: string;
		totalAmount: number;
		currency: string;
	}

	let { order }: { order: CompletedOrder } = $props();
</script>

<div class="rounded-2xl border border-emerald-200 bg-white p-8 text-center shadow-sm">
	<div class="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
		<svg class="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
			<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" />
		</svg>
	</div>
	<h1 class="mt-4 text-2xl font-bold text-store-header-text">
		{#if order.status === 'PAID'}
			Payment Confirmed — Order {order.orderNumber}
		{:else}
			Invoice Order Received — {order.orderNumber}
		{/if}
	</h1>
	<p class="mx-auto mt-2 max-w-lg text-sm text-stone-600">
		{#if order.status === 'PAID'}
			Thank you! Your {order.paymentMethod} payment of
			<strong>{formatCurrency(order.totalAmount, order.currency)}</strong> has been received and your coins are now queued for dispatch.
		{:else}
			Thank you! Your items have been reserved under Order <strong>{order.orderNumber}</strong>
			(Total: <strong>{formatCurrency(order.totalAmount, order.currency)}</strong>). Your commercial invoice has been issued and sent to your email with bank transfer details.
		{/if}
	</p>
	<div class="mt-6 flex flex-wrap justify-center gap-3">
		<a
			href="/account/orders/{order.orderNumber}/invoice"
			target="_blank"
			class="inline-flex items-center gap-1.5 rounded-lg border border-store-accent bg-store-accent px-5 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-store-accent-dark"
		>
			<svg class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
				<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
			</svg>
			View &amp; Print Invoice
		</a>
		<a
			href="/account"
			class="rounded-lg border border-stone-300 bg-white px-5 py-2.5 text-xs font-semibold text-stone-700 transition hover:bg-stone-50"
		>
			View in My Account
		</a>
		<a
			href="/"
			class="rounded-lg border border-stone-300 bg-white px-5 py-2.5 text-xs font-semibold text-stone-700 transition hover:bg-stone-50"
		>
			Return to Catalog
		</a>
	</div>
</div>
