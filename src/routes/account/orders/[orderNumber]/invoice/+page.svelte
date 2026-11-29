<!-- Copyright (C) 2026 Robert Scott -->
<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
	import { formatCurrency } from '$lib/utils/numismatics';

	let { data } = $props();
	const inv = $derived(data.invoice);
	const isPaid = $derived(inv.status === 'PAID' || inv.status === 'DISPATCHED');
	const isCancelled = $derived(inv.status === 'CANCELLED');

	const addressLines = $derived(
		[
			inv.shippingAddress?.recipientName || inv.customerName,
			inv.shippingAddress?.line1,
			inv.shippingAddress?.line2,
			inv.shippingAddress?.city,
			inv.shippingAddress?.county,
			inv.shippingAddress?.postcode,
			inv.shippingAddress?.countryName
		].filter(Boolean)
	);

	function handlePrint() {
		if (typeof window !== 'undefined') {
			window.print();
		}
	}
</script>

<svelte:head>
	<title>Invoice {inv.invoiceNumber} — {inv.storeName}</title>
</svelte:head>

<div class="min-h-screen bg-stone-100 py-6 text-stone-900 print:bg-white print:p-0">
	<!-- Screen-only top action bar -->
	<div class="mx-auto mb-6 flex max-w-4xl items-center justify-between px-4 print:hidden">
		<a
			href="/account"
			class="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3.5 py-2 text-xs font-semibold text-stone-700 shadow-xs transition hover:border-stone-400 hover:bg-stone-50"
		>
			<svg class="h-4 w-4 text-stone-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
				<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
			</svg>
			Back to Orders
		</a>

		<div class="flex items-center gap-3">
			<button
				onclick={handlePrint}
				class="inline-flex items-center gap-2 rounded-lg bg-stone-900 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-stone-800"
			>
				<svg class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
					<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
				</svg>
				Print / Save PDF
			</button>
		</div>
	</div>

	<!-- Printable A4 Invoice Container -->
	<div
		class="invoice-container mx-auto max-w-4xl rounded-2xl border border-stone-200 bg-white p-8 shadow-sm print:max-w-none print:rounded-none print:border-none print:p-0 print:shadow-none sm:p-12"
	>
		<!-- Header Banner -->
		<div class="border-b border-stone-200 pb-8">
			<div class="flex flex-wrap items-start justify-between gap-6">
				<div>
					<h1 class="text-2xl font-black tracking-tight text-stone-900 sm:text-3xl">
						{inv.storeName}
					</h1>
					<p class="mt-1 text-xs text-stone-500">{inv.storeAddress}</p>
					<p class="text-xs font-medium text-stone-600">{inv.storeEmail}</p>
					{#if inv.vatNumber}
						<p class="mt-1 text-xs font-mono text-stone-500">VAT Reg: {inv.vatNumber}</p>
					{/if}
				</div>

				<div class="text-right">
					<div class="inline-block rounded-md bg-stone-900 px-3 py-1 text-xs font-extrabold tracking-wider text-white uppercase">
						Commercial Invoice
					</div>
					<div class="mt-2 font-mono text-lg font-bold text-stone-900">
						{inv.invoiceNumber}
					</div>
					<div class="text-xs text-stone-500">
						Order Reference: <strong class="font-mono text-stone-800">{inv.orderNumber}</strong>
					</div>
					<div class="text-xs text-stone-500">
						Issue Date: <strong class="text-stone-700">{inv.createdAt}</strong>
					</div>
					<div class="mt-1">
						{#if isPaid}
							<span class="inline-flex items-center gap-1 rounded bg-green-100 px-2 py-0.5 text-xs font-bold text-green-800">
								<svg class="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
									<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M5 13l4 4L19 7" />
								</svg>
								PAID IN FULL
							</span>
						{:else}
							<span class="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">
								DUE: {inv.dueDate}
							</span>
						{/if}
					</div>
				</div>
			</div>
		</div>

		<!-- Bill To / Deliver To -->
		<div class="grid grid-cols-1 gap-6 border-b border-stone-200 py-6 sm:grid-cols-2">
			<div>
				<h2 class="text-xs font-bold tracking-wider text-stone-400 uppercase">
					Billed & Delivered To:
				</h2>
				<div class="mt-2 space-y-0.5 text-xs text-stone-800">
					{#each addressLines as line}
						<div>{line}</div>
					{/each}
					<div class="pt-1 font-medium text-blue-700">{inv.customerEmail}</div>
				</div>
			</div>

			<div class="sm:text-right">
				<h2 class="text-xs font-bold tracking-wider text-stone-400 uppercase">
					Order & Shipping Details:
				</h2>
				<div class="mt-2 space-y-1 text-xs text-stone-700">
					<div>Method: <strong>{inv.shippingLabel}</strong></div>
					<div>Payment Option: <strong>{inv.paymentMethod}</strong></div>
					<div>Status: <strong class="uppercase">{inv.status}</strong></div>
				</div>
			</div>
		</div>

		<!-- Line Items Table -->
		<div class="py-6">
			<table class="w-full border-collapse text-left text-xs">
				<thead>
					<tr class="border-b-2 border-stone-200 text-stone-500 uppercase">
						<th class="py-2.5 font-bold">Item Description</th>
						<th class="py-2.5 text-right font-bold">Price</th>
					</tr>
				</thead>
				<tbody class="divide-y divide-stone-100">
					{#each inv.items as item}
						<tr>
							<td class="py-3 pr-4">
								<div class="font-semibold text-stone-900">{item.title}</div>
								{#if item.sku}
									<div class="font-mono text-[11px] text-stone-400">#{item.sku}</div>
								{/if}
							</td>
							<td class="py-3 text-right font-mono font-bold text-stone-900">
								{formatCurrency(item.price, item.currency)}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>

		<!-- Financial Summary -->
		<div class="border-t border-stone-200 pt-4">
			<div class="flex justify-end">
				<div class="w-full max-w-xs space-y-2 text-xs">
					<div class="flex justify-between text-stone-600">
						<span>Items Subtotal:</span>
						<span class="font-mono">{formatCurrency(inv.subtotalAmount, inv.currency)}</span>
					</div>
					<div class="flex justify-between text-stone-600">
						<span>Shipping & Packaging:</span>
						<span class="font-mono">{formatCurrency(inv.shippingAmount, inv.currency)}</span>
					</div>
					{#if inv.taxAmount > 0}
						<div class="flex justify-between text-stone-600">
							<span>Tax ({inv.taxLabel}):</span>
							<span class="font-mono">{formatCurrency(inv.taxAmount, inv.currency)}</span>
						</div>
					{/if}
					<div class="flex items-center justify-between border-t-2 border-stone-900 pt-2 text-sm font-black text-stone-900">
						<span>Total {isPaid ? 'Paid' : 'Due'}:</span>
						<span class="font-mono text-base">{formatCurrency(inv.totalAmount, inv.currency)}</span>
					</div>
				</div>
			</div>
		</div>

		<!-- Remittance Advice / Bank Transfer Details -->
		{#if !isPaid && !isCancelled}
			<div class="mt-8 rounded-xl border border-green-200 bg-green-50/70 p-5 text-xs text-green-950 print:bg-white print:border-stone-300">
				<div class="flex items-center gap-2 font-bold text-green-900">
					<svg class="h-4 w-4 text-green-700" fill="none" viewBox="0 0 24 24" stroke="currentColor">
						<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
					</svg>
					<span>Bank Transfer / Remittance Details for Payment</span>
				</div>
				<p class="mt-1 text-[11px] text-green-800">
					Please send your payment via Direct Bank Transfer (BACS / Faster Payments) quoting your Order Reference:
				</p>

				<div class="mt-3 grid grid-cols-1 gap-2 border-t border-green-200 pt-3 sm:grid-cols-2">
					<div>
						<span class="text-green-700">Bank Name:</span>
						<strong class="ml-1 text-green-950">{inv.bankDetails.bankName}</strong>
					</div>
					<div>
						<span class="text-green-700">Account Beneficiary:</span>
						<strong class="ml-1 text-green-950">{inv.bankDetails.accountName}</strong>
					</div>
					<div>
						<span class="text-green-700">Sort Code:</span>
						<strong class="ml-1 font-mono text-green-950">{inv.bankDetails.sortCode}</strong>
					</div>
					<div>
						<span class="text-green-700">Account Number:</span>
						<strong class="ml-1 font-mono text-green-950">{inv.bankDetails.accountNumber}</strong>
					</div>
					{#if inv.bankDetails.iban}
						<div class="sm:col-span-2">
							<span class="text-green-700">IBAN:</span>
							<strong class="ml-1 font-mono text-green-950">{inv.bankDetails.iban}</strong>
						</div>
					{/if}
					<div class="sm:col-span-2 rounded bg-green-100/80 p-2 font-semibold text-green-900">
						Payment Reference: <span class="font-mono text-xs font-bold text-green-950">{inv.orderNumber}</span>
					</div>
				</div>
			</div>
		{/if}

		<!-- Footer Notice -->
		<div class="mt-8 border-t border-stone-200 pt-4 text-center text-[11px] text-stone-500">
			<p>{inv.footerNote}</p>
			<p class="mt-1 text-stone-400">
				Thank you for collecting with {inv.storeName}! For inquiries regarding this invoice, contact {inv.storeEmail}.
			</p>
		</div>
	</div>
</div>

<style>
	@media print {
		:global(body) {
			background-color: white !important;
		}
		.invoice-container {
			box-shadow: none !important;
			border: none !important;
			padding: 0 !important;
			width: 100% !important;
			max-width: 100% !important;
		}
	}
</style>
