<!-- Copyright (C) 2026 Robert Scott -->
<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { beforeNavigate, goto, invalidateAll } from '$app/navigation';
	import { bundleStore } from '$lib/stores/bundleStore';
	import { formatCurrency } from '$lib/utils/numismatics';
	import { COUNTRIES } from '$lib/constants/countries';
	import { filterShippingOptionsForCountry } from '$lib/utils/shippingZones';
	import {
		computeCheckoutTotals,
		formatInvoiceApprovalPendingMessage,
		resolveDefaultPaymentMethod,
		type CheckoutPaymentMethod
	} from '$lib/utils/checkoutState';
	import AddressForm from '$lib/components/AddressForm.svelte';
	import CheckoutConfirmation from '$lib/components/checkout/CheckoutConfirmation.svelte';
	import CheckoutOrderSummary from '$lib/components/checkout/CheckoutOrderSummary.svelte';
	import PayPalButtons from '$lib/components/checkout/PayPalButtons.svelte';

	let { data } = $props();
	const branding = $derived(data.storefront.branding);
	const shippingRates = $derived(data.storefront.shippingRates);
	const termsConfig = $derived(data.storefront.termsPage);
	const paypalConfig = $derived(data.paypal || { available: false, clientId: null, environment: 'sandbox' });
	const taxConfig = $derived(data.tax ?? null);
	const paymentMethodsConfig = $derived(
		data.storefront.paymentMethods || {
			enableStripe: false,
			enablePaypal: true,
			enableInvoice: true
		}
	);

	interface SavedAddress {
		id: string;
		label: string;
		recipientName: string;
		line1: string;
		line2: string | null;
		city: string;
		county: string | null;
		postcode: string;
		countryCode: string;
		countryName: string;
		isDefault: boolean;
	}

	let customerOverride = $state<typeof data.customer>(null);
	const customer = $derived(customerOverride ?? data.customer);
	let addresses = $state<SavedAddress[]>([]);
	let selectedAddressId = $state<string>('NEW');

	// Inline new address fields
	let newRecipient = $state('');
	let newLine1 = $state('');
	let newLine2 = $state('');
	let newCity = $state('');
	let newCounty = $state('');
	let newPostcode = $state('');
	let newCountryCode = $state('GB');

	let selectedShippingId = $state('');
	let selectedPaymentMethod = $state<CheckoutPaymentMethod>('PAYPAL');
	let customerNote = $state('');
	let termsAccepted = $state(false);

	let loadingAccount = $state(true);
	let submitting = $state(false);
	let errorMsg = $state('');
	let infoMsg = $state('');

	let pendingOnlineOrder = $state<{
		id: string;
		orderNumber: string;
		paymentMethod: string;
		totalAmount: number;
		currency: string;
	} | null>(null);

	let completedOrder = $state<{
		id: string;
		orderNumber: string;
		status: string;
		paymentMethod: string;
		totalAmount: number;
		currency: string;
	} | null>(null);

	const activeCountryCode = $derived.by(() => {
		if (selectedAddressId !== 'NEW') {
			const found = addresses.find((a) => a.id === selectedAddressId);
			if (found) return found.countryCode.toUpperCase();
		}
		return newCountryCode.toUpperCase();
	});

	const matchingShippingOptions = $derived.by(() =>
		filterShippingOptionsForCountry(shippingRates?.options || [], activeCountryCode)
	);

	$effect(() => {
		const opts = matchingShippingOptions;
		if (opts.length > 0 && !opts.some((o) => o.id === selectedShippingId)) {
			selectedShippingId = opts[0].id;
		}
	});

	$effect(() => {
		const nextMethod = resolveDefaultPaymentMethod(
			selectedPaymentMethod,
			paymentMethodsConfig,
			Boolean(customer?.invoiceApproved)
		);
		if (nextMethod !== selectedPaymentMethod) {
			selectedPaymentMethod = nextMethod;
		}
	});

	const checkoutCurrency = $derived($bundleStore[0]?.currency || 'GBP');

	const selectedShippingOption = $derived(
		matchingShippingOptions.find((o) => o.id === selectedShippingId) || matchingShippingOptions[0]
	);
	const shippingAmount = $derived(Number(selectedShippingOption?.amount ?? 1.25));
	const minimumBundleValue = $derived(Number(shippingRates?.minimumBundleValue ?? 0));
	const totals = $derived(
		computeCheckoutTotals($bundleStore, shippingAmount, minimumBundleValue, {
			countryCode: activeCountryCode,
			taxConfig
		})
	);
	const basketSubtotal = $derived(totals.subtotal);
	const taxAmount = $derived(totals.taxAmount);
	const taxLabel = $derived(totals.taxLabel);
	const orderTotal = $derived(totals.orderTotal);
	const meetsMinimum = $derived(totals.meetsMinimum);
	const amountNeededToMeetMinimum = $derived(totals.amountNeededToMeetMinimum);

	let presenceTimer: ReturnType<typeof setInterval> | null = null;
	let isCheckoutMounted = false;
	let removeWindowUnloadListeners: (() => void) | null = null;

	function sendCheckoutPresence(active = true) {
		if (typeof window === 'undefined') return;
		if (active && !isCheckoutMounted) return;
		const count = active && !completedOrder ? $bundleStore.length : 0;
		const payload = JSON.stringify({ itemCount: count, active: count > 0 });
		fetch('/api/checkout/presence', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: payload,
			keepalive: true
		}).catch(() => {});
	}

	function leaveCheckoutPresence() {
		isCheckoutMounted = false;
		if (presenceTimer) {
			clearInterval(presenceTimer);
			presenceTimer = null;
		}
		if (removeWindowUnloadListeners) {
			removeWindowUnloadListeners();
			removeWindowUnloadListeners = null;
		}
		sendCheckoutPresence(false);
	}

	beforeNavigate(() => {
		leaveCheckoutPresence();
	});

	$effect(() => {
		const count = $bundleStore.length;
		const done = Boolean(completedOrder);
		if (!loadingAccount && isCheckoutMounted) {
			sendCheckoutPresence(!done && count > 0);
		}
	});

	onDestroy(() => {
		leaveCheckoutPresence();
	});

	onMount(async () => {
		if (!data.customer) {
			await goto('/login?redirect=/checkout');
			return;
		}
		if (!data.customer.emailVerified) {
			await goto('/login?redirect=/checkout');
			return;
		}
		isCheckoutMounted = true;
		sendCheckoutPresence(true);
		presenceTimer = setInterval(() => sendCheckoutPresence(true), 30_000);
		const handlePageHide = () => leaveCheckoutPresence();
		window.addEventListener('pagehide', handlePageHide);
		window.addEventListener('beforeunload', handlePageHide);
		removeWindowUnloadListeners = () => {
			window.removeEventListener('pagehide', handlePageHide);
			window.removeEventListener('beforeunload', handlePageHide);
		};
		try {
			const res = await fetch('/api/account');
			if (res.ok) {
				const payload = await res.json();
				customerOverride = payload.customer;
				addresses = payload.addresses || [];
				if (addresses.length > 0) {
					const def = addresses.find((a) => a.isDefault) || addresses[0];
					selectedAddressId = def.id;
				} else {
					selectedAddressId = 'NEW';
					newRecipient = customer?.name || '';
				}
			}
		} finally {
			loadingAccount = false;
		}
	});

	async function handleRequestInvoiceApproval() {
		errorMsg = '';
		infoMsg = '';
		const res = await fetch('/api/account', {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ action: 'REQUEST_INVOICE_APPROVAL' })
		});
		const result = await res.json();
		if (res.ok) {
			customerOverride = result.customer;
			infoMsg = formatInvoiceApprovalPendingMessage(paymentMethodsConfig);
		} else {
			errorMsg = result.message || 'Could not request Invoice approval.';
		}
	}

	async function handlePlaceOrder(e: SubmitEvent) {
		e.preventDefault();
		errorMsg = '';
		infoMsg = '';

		if (!meetsMinimum) {
			errorMsg = `Basket subtotal (£${basketSubtotal.toFixed(2)}) is below the minimum order value of £${minimumBundleValue.toFixed(2)}.`;
			return;
		}

		submitting = true;
		try {
			const countryObj = COUNTRIES.find((c) => c.code === newCountryCode) || COUNTRIES[0];
			const res = await fetch('/api/checkout', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					inventoryItemIds: $bundleStore.map((i) => i.inventoryItemId),
					addressId: selectedAddressId !== 'NEW' ? selectedAddressId : undefined,
					newAddress:
						selectedAddressId === 'NEW'
							? {
									recipientName: newRecipient,
									line1: newLine1,
									line2: newLine2,
									city: newCity,
									county: newCounty,
									postcode: newPostcode,
									countryCode: countryObj.code,
									countryName: countryObj.name,
									saveToAccount: true
							  }
							: undefined,
					shippingOptionId: selectedShippingOption?.id,
					paymentMethod: selectedPaymentMethod,
					customerNote,
					termsAccepted
				})
			});
			const result = await res.json();
			if (!res.ok) {
				errorMsg = result.message || 'Unable to create order.';
			} else if (result.requiresOnlinePayment) {
				pendingOnlineOrder = result.order;
			} else {
				// Invoice order completed
				bundleStore.clear();
				await invalidateAll();
				completedOrder = result.order;
			}
		} catch {
			errorMsg = 'Network error while submitting your order.';
		} finally {
			submitting = false;
		}
	}

	async function handlePayPalSuccess(order: NonNullable<typeof completedOrder>) {
		bundleStore.clear();
		await invalidateAll();
		completedOrder = order;
		pendingOnlineOrder = null;
	}

	async function handleConfirmOnlinePayment() {
		if (!pendingOnlineOrder) return;
		submitting = true;
		errorMsg = '';
		try {
			const res = await fetch('/api/checkout/confirm', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					orderId: pendingOnlineOrder.id,
					simulatedDevPayment: true
				})
			});
			const result = await res.json();
			if (!res.ok) {
				errorMsg = result.message || 'Payment confirmation failed.';
			} else {
				bundleStore.clear();
				await invalidateAll();
				completedOrder = result.order;
				pendingOnlineOrder = null;
			}
		} catch {
			errorMsg = 'Network error while confirming payment.';
		} finally {
			submitting = false;
		}
	}
</script>

<svelte:head>
	<title>Checkout — {branding.storeName}</title>
</svelte:head>

<div class="mx-auto max-w-5xl">
	{#if loadingAccount}
		<div class="space-y-6 animate-pulse">
			<div class="h-8 w-48 rounded-lg bg-stone-200"></div>
			<div class="grid grid-cols-1 gap-8 lg:grid-cols-12">
				<div class="space-y-6 lg:col-span-7">
					<div class="h-44 rounded-2xl bg-stone-200"></div>
					<div class="h-32 rounded-2xl bg-stone-200"></div>
					<div class="h-32 rounded-2xl bg-stone-200"></div>
				</div>
				<div class="lg:col-span-5">
					<div class="h-72 rounded-2xl bg-stone-200"></div>
				</div>
			</div>
		</div>
	{:else if completedOrder}
		<CheckoutConfirmation order={completedOrder} />
	{:else if pendingOnlineOrder}
		<div class="mx-auto max-w-lg rounded-2xl border border-stone-200 bg-white p-8 shadow-sm">
			<h1 class="text-lg font-bold text-store-header-text">
				Complete Payment
			</h1>
			<p class="mt-1 text-xs text-stone-500">
				Order <strong class="font-mono text-stone-800">{pendingOnlineOrder.orderNumber}</strong> • Items locked for 20 minutes during payment
			</p>

			<div class="mt-5 rounded-xl border border-store-chip-border bg-store-chip-bg/60 p-4 text-sm text-store-header-text">
				<div class="flex items-center justify-between font-bold">
					<span>Total Due</span>
					<span class="font-mono text-base">{formatCurrency(pendingOnlineOrder.totalAmount, pendingOnlineOrder.currency)}</span>
				</div>
			</div>

			{#if errorMsg}
				<div class="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
					{errorMsg}
				</div>
			{/if}

			{#if pendingOnlineOrder.paymentMethod === 'PAYPAL' && paypalConfig.available && paypalConfig.clientId}
				<PayPalButtons
					orderId={pendingOnlineOrder.id}
					clientId={paypalConfig.clientId}
					currency={pendingOnlineOrder.currency || 'GBP'}
					onSuccess={handlePayPalSuccess}
					onError={(msg) => (errorMsg = msg)}
					onSubmittingChange={(val) => (submitting = val)}
				/>
			{:else}
				<div class="mt-6 space-y-3">
					<button
						type="button"
						disabled={submitting}
						onclick={handleConfirmOnlinePayment}
						class="w-full rounded-lg bg-emerald-600 px-5 py-3 text-sm font-bold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
					>
						{submitting
							? 'Confirming Payment...'
							: `Pay £${pendingOnlineOrder.totalAmount.toFixed(2)} with ${pendingOnlineOrder.paymentMethod} Now`}
					</button>
				</div>
			{/if}
		</div>
	{:else if $bundleStore.length === 0}
		<div class="rounded-2xl border border-stone-200 bg-white p-8 text-center shadow-2xs">
			<h1 class="text-lg font-bold text-store-header-text">Your Basket is Empty</h1>
			<p class="mt-2 text-xs text-stone-500">
				Add coins or stamps from the catalog to proceed to checkout.
			</p>
			<a
				href="/"
				class="mt-5 inline-block rounded-lg bg-store-accent px-5 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-store-accent-dark"
			>
				Browse Catalog
			</a>
		</div>
	{:else}
		<form onsubmit={handlePlaceOrder} class="grid grid-cols-1 gap-8 lg:grid-cols-12">
			<!-- Left Column: Delivery Address, Shipping & Payment Method -->
			<div class="space-y-6 lg:col-span-7">
				{#if errorMsg}
					<div class="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800">
						{errorMsg}
					</div>
				{/if}
				{#if infoMsg}
					<div class="rounded-xl border border-store-chip-border bg-store-chip-bg px-4 py-3 text-xs font-medium text-store-chip-text">
						{infoMsg}
					</div>
				{/if}

				<!-- Step 1: Delivery Address -->
				<div class="rounded-2xl border border-stone-200 bg-white p-6 shadow-2xs">
					<div class="flex items-center justify-between">
						<h2 class="text-sm font-bold tracking-wide text-store-header-text uppercase">
							1. Delivery Address
						</h2>
						<a href="/account" class="text-xs font-semibold text-store-accent hover:underline">
							Manage Saved Addresses
						</a>
					</div>

					{#if addresses.length > 0}
						<div class="mt-4 space-y-2.5">
							{#each addresses as addr (addr.id)}
								<label
									class="flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 text-xs transition {selectedAddressId === addr.id
										? 'border-store-accent bg-store-chip-bg/40'
										: 'border-stone-200 hover:bg-stone-50'}"
								>
									<input
										type="radio"
										name="deliveryAddress"
										value={addr.id}
										bind:group={selectedAddressId}
										class="mt-0.5"
									/>
									<div>
										<div class="font-bold text-stone-900">
											{addr.recipientName}
											{#if addr.isDefault}
												<span class="ml-1.5 rounded bg-stone-200 px-1.5 py-0.5 text-[10px] font-semibold text-stone-700">Default</span>
											{/if}
										</div>
										<div class="mt-0.5 text-stone-600">
											{addr.line1}{#if addr.line2}, {addr.line2}{/if}, {addr.city}, {addr.postcode} ({addr.countryName})
										</div>
									</div>
								</label>
							{/each}

							<label
								class="flex cursor-pointer items-center gap-3 rounded-xl border p-3 text-xs font-semibold transition {selectedAddressId === 'NEW'
									? 'border-store-accent bg-store-chip-bg/40 text-store-header-text'
									: 'border-stone-200 text-stone-700 hover:bg-stone-50'}"
							>
								<input
									type="radio"
									name="deliveryAddress"
									value="NEW"
									bind:group={selectedAddressId}
								/>
								<span>+ Deliver to a new address</span>
							</label>
						</div>
					{/if}

					{#if selectedAddressId === 'NEW'}
						<div class="mt-4 rounded-xl border border-stone-200 bg-stone-50 p-4">
							<AddressForm
								bind:recipientName={newRecipient}
								bind:line1={newLine1}
								bind:line2={newLine2}
								bind:city={newCity}
								bind:county={newCounty}
								bind:postcode={newPostcode}
								bind:countryCode={newCountryCode}
								idPrefix="chk"
								required={true}
								recipientLabel="Recipient Name"
							/>
						</div>
					{/if}
				</div>

				<!-- Step 2: Postage / Shipping Method -->
				<div class="rounded-2xl border border-stone-200 bg-white p-6 shadow-2xs">
					<h2 class="text-sm font-bold tracking-wide text-store-header-text uppercase">
						2. Postage &amp; Packing
					</h2>
					<div class="mt-3 space-y-2">
						{#each matchingShippingOptions as opt (opt.id)}
							<label
								class="flex cursor-pointer items-center justify-between rounded-xl border p-3.5 text-xs transition {selectedShippingId === opt.id
									? 'border-store-accent bg-store-chip-bg/40 font-bold text-store-header-text'
									: 'border-stone-200 text-stone-700 hover:bg-stone-50'}"
							>
								<div class="flex items-center gap-2.5">
									<input
										type="radio"
										name="shippingOption"
										value={opt.id}
										bind:group={selectedShippingId}
									/>
									<span>{opt.label}</span>
								</div>
								<span class="font-mono font-bold">{formatCurrency(opt.amount, checkoutCurrency)}</span>
							</label>
						{/each}
					</div>
				</div>

				<!-- Step 3: Payment Method (Configured from Backoffice) -->
				<div class="rounded-2xl border border-stone-200 bg-white p-6 shadow-2xs">
					<h2 class="text-sm font-bold tracking-wide text-store-header-text uppercase">
						3. Payment Method
					</h2>

					<div class="mt-3 space-y-2.5">
						{#if paymentMethodsConfig.enablePaypal}
							<label
								class="flex cursor-pointer items-center justify-between rounded-xl border p-3.5 text-xs transition {selectedPaymentMethod === 'PAYPAL'
									? 'border-store-accent bg-store-chip-bg/40 font-bold text-store-header-text'
									: 'border-stone-200 text-stone-700 hover:bg-stone-50'}"
							>
								<div class="flex items-center gap-2.5">
									<input
										type="radio"
										name="paymentMethod"
										value="PAYPAL"
										bind:group={selectedPaymentMethod}
									/>
									<div>
										<div class="font-bold">PayPal Online Checkout</div>
										<div class="text-[11px] font-normal text-stone-500">
											Instant online payment via PayPal
										</div>
									</div>
								</div>
								<span class="rounded bg-store-chip-bg px-2 py-0.5 text-[10px] font-bold text-store-header-text">Instant</span>
							</label>
						{/if}

						{#if paymentMethodsConfig.enableStripe}
							<label
								class="flex cursor-pointer items-center justify-between rounded-xl border p-3.5 text-xs transition {selectedPaymentMethod === 'STRIPE'
									? 'border-store-accent bg-store-chip-bg/40 font-bold text-store-header-text'
									: 'border-stone-200 text-stone-700 hover:bg-stone-50'}"
							>
								<div class="flex items-center gap-2.5">
									<input
										type="radio"
										name="paymentMethod"
										value="STRIPE"
										bind:group={selectedPaymentMethod}
									/>
									<div>
										<div class="font-bold">Debit or Credit Card (Stripe)</div>
										<div class="text-[11px] font-normal text-stone-500">
											Instant card payment via Stripe Checkout
										</div>
									</div>
								</div>
								<span class="rounded bg-store-chip-bg px-2 py-0.5 text-[10px] font-bold text-store-header-text">Instant</span>
							</label>
						{/if}

						{#if paymentMethodsConfig.enableInvoice}
							{#if customer?.invoiceApproved}
								<label
									class="flex cursor-pointer items-center justify-between rounded-xl border p-3.5 text-xs transition {selectedPaymentMethod === 'INVOICE'
										? 'border-store-accent bg-store-chip-bg/40 font-bold text-store-header-text'
										: 'border-stone-200 text-stone-700 hover:bg-stone-50'}"
								>
									<div class="flex items-center gap-2.5">
										<input
											type="radio"
											name="paymentMethod"
											value="INVOICE"
											bind:group={selectedPaymentMethod}
										/>
										<div>
											<div class="font-bold">Pay by Invoice (Bank Transfer, Cheque, or Postal Order)</div>
											<div class="text-[11px] font-normal text-stone-500">
												Items are reserved for your order and the seller will send your invoice
											</div>
										</div>
									</div>
									<span class="rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">Approved ✓</span>
								</label>
							{:else}
								<div class="rounded-xl border border-stone-200 bg-stone-50 p-3.5 text-xs text-stone-600">
									<div class="flex items-center justify-between">
										<span class="font-semibold text-stone-800">
											Pay by Invoice (Bank Transfer / Cheque / Postal Order)
										</span>
										{#if customer?.invoiceRequested}
											<span class="rounded bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
												Approval Pending
											</span>
										{:else}
											<button
												type="button"
												onclick={handleRequestInvoiceApproval}
												class="rounded-md border border-store-accent bg-white px-2.5 py-1 text-[11px] font-bold text-store-accent hover:bg-store-surface-tint cursor-pointer"
											>
												Request Approval
											</button>
										{/if}
									</div>
									<p class="mt-1 text-[11px] text-stone-500">
										Offline invoice payments (Bank Transfer, Cheque, or Postal Order) are available upon seller approval.
									</p>
								</div>
							{/if}
						{/if}
					</div>

					<div class="mt-4">
						<label for="chk-note" class="block text-xs font-medium text-stone-600">
							Order Note (Optional)
						</label>
						<input
							id="chk-note"
							type="text"
							bind:value={customerNote}
							placeholder="Any special delivery or payment note..."
							class="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-xs"
						/>
					</div>
				</div>
			</div>

			<!-- Right Column: Order Summary & Submit -->
			<div class="lg:col-span-5">
				<CheckoutOrderSummary
					items={$bundleStore}
					{checkoutCurrency}
					{basketSubtotal}
					shippingLabel={selectedShippingOption?.label || 'Postage'}
					{shippingAmount}
					{taxAmount}
					{taxLabel}
					{orderTotal}
					{meetsMinimum}
					{amountNeededToMeetMinimum}
					requireTermsAck={Boolean(termsConfig?.requireTermsAcknowledgementOnInquiry)}
					bind:termsAccepted
					{submitting}
					{selectedPaymentMethod}
					onRemoveItem={(id) => bundleStore.remove(id)}
				/>
			</div>
		</form>
	{/if}
</div>
