<script lang="ts">
	import { onMount } from 'svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import { bundleStore } from '$lib/stores/bundleStore';
	import { formatNumismaticTitle } from '$lib/utils/numismatics';

	let { data } = $props();
	const branding = $derived(data.storefront.branding);
	const shippingRates = $derived(data.storefront.shippingRates);
	const termsConfig = $derived(data.storefront.termsPage);
	const paymentMethodsConfig = $derived(
		data.storefront.paymentMethods || {
			enableStripe: true,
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

	const EUROPE_CODES = new Set([
		'IE', 'FR', 'DE', 'BE', 'NL', 'ES', 'IT', 'PT', 'AT', 'CH', 'SE', 'DK', 'NO', 'FI', 'PL', 'CZ', 'GR'
	]);

	const COUNTRIES = [
		{ code: 'GB', name: 'United Kingdom' },
		{ code: 'IE', name: 'Ireland' },
		{ code: 'FR', name: 'France' },
		{ code: 'DE', name: 'Germany' },
		{ code: 'BE', name: 'Belgium' },
		{ code: 'NL', name: 'Netherlands' },
		{ code: 'ES', name: 'Spain' },
		{ code: 'IT', name: 'Italy' },
		{ code: 'PT', name: 'Portugal' },
		{ code: 'AT', name: 'Austria' },
		{ code: 'CH', name: 'Switzerland' },
		{ code: 'SE', name: 'Sweden' },
		{ code: 'DK', name: 'Denmark' },
		{ code: 'NO', name: 'Norway' },
		{ code: 'PL', name: 'Poland' },
		{ code: 'US', name: 'United States' },
		{ code: 'CA', name: 'Canada' },
		{ code: 'AU', name: 'Australia' },
		{ code: 'NZ', name: 'New Zealand' },
		{ code: 'JP', name: 'Japan' }
	];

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
	let selectedPaymentMethod = $state<'PAYPAL' | 'STRIPE' | 'INVOICE'>('PAYPAL');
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

	const matchingShippingOptions = $derived.by(() => {
		const allOpts = shippingRates?.options || [];
		if (allOpts.length === 0) return [];
		const cc = activeCountryCode;
		const filtered = allOpts.filter((opt) => {
			const idLow = opt.id.toLowerCase();
			const lblLow = opt.label.toLowerCase();
			if (cc === 'GB' || cc === 'UK') {
				return idLow.includes('uk') || lblLow.includes('uk') || (!idLow.includes('europe') && !idLow.includes('row'));
			}
			if (EUROPE_CODES.has(cc)) {
				return idLow.includes('europe') || lblLow.includes('europe');
			}
			return idLow.includes('row') || lblLow.includes('world') || lblLow.includes('international');
		});
		return filtered.length > 0 ? filtered : allOpts;
	});

	$effect(() => {
		const opts = matchingShippingOptions;
		if (opts.length > 0 && !opts.some((o) => o.id === selectedShippingId)) {
			selectedShippingId = opts[0].id;
		}
	});

	$effect(() => {
		if (selectedPaymentMethod === 'PAYPAL' && !paymentMethodsConfig.enablePaypal) {
			if (paymentMethodsConfig.enableStripe) selectedPaymentMethod = 'STRIPE';
			else if (paymentMethodsConfig.enableInvoice && customer?.invoiceApproved) selectedPaymentMethod = 'INVOICE';
		} else if (selectedPaymentMethod === 'STRIPE' && !paymentMethodsConfig.enableStripe) {
			if (paymentMethodsConfig.enablePaypal) selectedPaymentMethod = 'PAYPAL';
			else if (paymentMethodsConfig.enableInvoice && customer?.invoiceApproved) selectedPaymentMethod = 'INVOICE';
		}
	});

	const basketSubtotal = $derived(
		$bundleStore.reduce((sum, item) => sum + Number(item.askingPrice || 0), 0)
	);
	const selectedShippingOption = $derived(
		matchingShippingOptions.find((o) => o.id === selectedShippingId) || matchingShippingOptions[0]
	);
	const shippingAmount = $derived(Number(selectedShippingOption?.amount ?? 1.25));
	const orderTotal = $derived(Number((basketSubtotal + shippingAmount).toFixed(2)));
	const minimumBundleValue = $derived(Number(shippingRates?.minimumBundleValue ?? 0));
	const meetsMinimum = $derived(
		minimumBundleValue <= 0 || basketSubtotal + 0.001 >= minimumBundleValue
	);
	const amountNeededToMeetMinimum = $derived(Math.max(0, minimumBundleValue - basketSubtotal));

	onMount(async () => {
		if (!data.customer) {
			await goto('/login?redirect=/checkout');
			return;
		}
		if (!data.customer.emailVerified) {
			await goto('/login?redirect=/checkout');
			return;
		}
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
			infoMsg =
				'Your request for Pay by Invoice approval has been sent to the seller. You can pay immediately with PayPal/Stripe or wait for Backoffice approval.';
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
	{#if completedOrder}
		<div class="rounded-2xl border border-emerald-200 bg-white p-8 text-center shadow-sm">
			<div class="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
				✓
			</div>
			<h1 class="mt-4 text-2xl font-bold text-[#041E49]">
				{#if completedOrder.status === 'PAID'}
					Payment Confirmed — Order {completedOrder.orderNumber}
				{:else}
					Invoice Order Received — {completedOrder.orderNumber}
				{/if}
			</h1>
			<p class="mx-auto mt-2 max-w-lg text-sm text-stone-600">
				{#if completedOrder.status === 'PAID'}
					Thank you! Your {completedOrder.paymentMethod} payment of <strong>£{completedOrder.totalAmount.toFixed(2)}</strong> has been received and your coins are now queued for dispatch.
				{:else}
					Thank you! Your items have been reserved under Order <strong>{completedOrder.orderNumber}</strong> (Total: <strong>£{completedOrder.totalAmount.toFixed(2)}</strong>). We will issue your invoice shortly.
				{/if}
			</p>
			<div class="mt-6 flex justify-center gap-3">
				<a
					href="/account"
					class="rounded-lg bg-[#1976D2] px-5 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-[#1565C0]"
				>
					View Order in My Account
				</a>
				<a
					href="/"
					class="rounded-lg border border-stone-300 bg-white px-5 py-2.5 text-xs font-semibold text-stone-700 transition hover:bg-stone-50"
				>
					Return to Catalog
				</a>
			</div>
		</div>
	{:else if pendingOnlineOrder}
		<div class="mx-auto max-w-lg rounded-2xl border border-stone-200 bg-white p-8 shadow-sm">
			<h1 class="text-lg font-bold text-[#041E49]">
				Complete {pendingOnlineOrder.paymentMethod} Payment
			</h1>
			<p class="mt-1 text-xs text-stone-500">
				Order <strong class="font-mono text-stone-800">{pendingOnlineOrder.orderNumber}</strong> • Items locked for 20 minutes during payment
			</p>

			<div class="mt-5 rounded-xl border border-blue-200 bg-blue-50/60 p-4 text-sm text-[#041E49]">
				<div class="flex items-center justify-between font-bold">
					<span>Total Due ({pendingOnlineOrder.paymentMethod})</span>
					<span class="font-mono text-base">£{pendingOnlineOrder.totalAmount.toFixed(2)}</span>
				</div>
			</div>

			{#if errorMsg}
				<div class="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
					{errorMsg}
				</div>
			{/if}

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
		</div>
	{:else if $bundleStore.length === 0}
		<div class="rounded-2xl border border-stone-200 bg-white p-8 text-center shadow-2xs">
			<h1 class="text-lg font-bold text-[#041E49]">Your Basket is Empty</h1>
			<p class="mt-2 text-xs text-stone-500">
				Add coins or stamps from the catalog to proceed to checkout.
			</p>
			<a
				href="/"
				class="mt-5 inline-block rounded-lg bg-[#1976D2] px-5 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-[#1565C0]"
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
					<div class="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs font-medium text-blue-900">
						{infoMsg}
					</div>
				{/if}

				<!-- Step 1: Delivery Address -->
				<div class="rounded-2xl border border-stone-200 bg-white p-6 shadow-2xs">
					<div class="flex items-center justify-between">
						<h2 class="text-sm font-bold tracking-wide text-[#041E49] uppercase">
							1. Delivery Address
						</h2>
						<a href="/account" class="text-xs font-semibold text-[#1976D2] hover:underline">
							Manage Saved Addresses
						</a>
					</div>

					{#if addresses.length > 0}
						<div class="mt-4 space-y-2.5">
							{#each addresses as addr (addr.id)}
								<label
									class="flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 text-xs transition {selectedAddressId === addr.id
										? 'border-[#1976D2] bg-blue-50/40'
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
									? 'border-[#1976D2] bg-blue-50/40 text-[#041E49]'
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
						<div class="mt-4 space-y-3 rounded-xl border border-stone-200 bg-stone-50 p-4">
							<div>
								<label for="chk-recipient" class="block text-xs font-medium text-stone-700">Recipient Name *</label>
								<input id="chk-recipient" type="text" required bind:value={newRecipient} class="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm" />
							</div>
							<div>
								<label for="chk-line1" class="block text-xs font-medium text-stone-700">Address Line 1 *</label>
								<input id="chk-line1" type="text" required bind:value={newLine1} placeholder="House number and street" class="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm" />
							</div>
							<div>
								<label for="chk-line2" class="block text-xs font-medium text-stone-700">Address Line 2 (Optional)</label>
								<input id="chk-line2" type="text" bind:value={newLine2} class="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm" />
							</div>
							<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
								<div>
									<label for="chk-city" class="block text-xs font-medium text-stone-700">Town / City *</label>
									<input id="chk-city" type="text" required bind:value={newCity} class="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm" />
								</div>
								<div>
									<label for="chk-county" class="block text-xs font-medium text-stone-700">County / State</label>
									<input id="chk-county" type="text" bind:value={newCounty} class="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm" />
								</div>
							</div>
							<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
								<div>
									<label for="chk-postcode" class="block text-xs font-medium text-stone-700">Postcode / ZIP *</label>
									<input id="chk-postcode" type="text" required bind:value={newPostcode} class="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm" />
								</div>
								<div>
									<label for="chk-country" class="block text-xs font-medium text-stone-700">Country *</label>
									<select id="chk-country" bind:value={newCountryCode} class="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm">
										{#each COUNTRIES as c}
											<option value={c.code}>{c.name}</option>
										{/each}
									</select>
								</div>
							</div>
						</div>
					{/if}
				</div>

				<!-- Step 2: Postage / Shipping Method -->
				<div class="rounded-2xl border border-stone-200 bg-white p-6 shadow-2xs">
					<h2 class="text-sm font-bold tracking-wide text-[#041E49] uppercase">
						2. Postage &amp; Packing
					</h2>
					<div class="mt-3 space-y-2">
						{#each matchingShippingOptions as opt (opt.id)}
							<label
								class="flex cursor-pointer items-center justify-between rounded-xl border p-3.5 text-xs transition {selectedShippingId === opt.id
									? 'border-[#1976D2] bg-blue-50/40 font-bold text-[#041E49]'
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
								<span class="font-mono font-bold">£{opt.amount.toFixed(2)}</span>
							</label>
						{/each}
					</div>
				</div>

				<!-- Step 3: Payment Method (Configured from Backoffice) -->
				<div class="rounded-2xl border border-stone-200 bg-white p-6 shadow-2xs">
					<h2 class="text-sm font-bold tracking-wide text-[#041E49] uppercase">
						3. Payment Method
					</h2>

					<div class="mt-3 space-y-2.5">
						{#if paymentMethodsConfig.enablePaypal}
							<label
								class="flex cursor-pointer items-center justify-between rounded-xl border p-3.5 text-xs transition {selectedPaymentMethod === 'PAYPAL'
									? 'border-[#1976D2] bg-blue-50/40 font-bold text-[#041E49]'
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
								<span class="rounded bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-[#041E49]">Instant</span>
							</label>
						{/if}

						{#if paymentMethodsConfig.enableStripe}
							<label
								class="flex cursor-pointer items-center justify-between rounded-xl border p-3.5 text-xs transition {selectedPaymentMethod === 'STRIPE'
									? 'border-[#1976D2] bg-blue-50/40 font-bold text-[#041E49]'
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
								<span class="rounded bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-[#041E49]">Instant</span>
							</label>
						{/if}

						{#if paymentMethodsConfig.enableInvoice}
							{#if customer?.invoiceApproved}
								<label
									class="flex cursor-pointer items-center justify-between rounded-xl border p-3.5 text-xs transition {selectedPaymentMethod === 'INVOICE'
										? 'border-[#1976D2] bg-blue-50/40 font-bold text-[#041E49]'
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
												class="rounded-md border border-[#1976D2] bg-white px-2.5 py-1 text-[11px] font-bold text-[#1976D2] hover:bg-blue-50 cursor-pointer"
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
				<div class="sticky top-20 rounded-2xl border border-stone-200 bg-white p-6 shadow-2xs">
					<h2 class="text-sm font-bold tracking-wide text-[#041E49] uppercase">
						Order Summary ({$bundleStore.length} {$bundleStore.length === 1 ? 'item' : 'items'})
					</h2>

					<div class="mt-4 max-h-72 divide-y divide-stone-100 overflow-y-auto pr-1 text-xs">
						{#each $bundleStore as item (item.inventoryItemId)}
							<div class="flex items-center justify-between gap-2 py-2.5">
								<div class="min-w-0 flex-1">
									<div class="truncate font-semibold text-stone-800">{formatNumismaticTitle(item.title) || item.title}</div>
									{#if item.sku}
										<div class="font-mono text-[10px] text-stone-400">#{item.sku}</div>
									{/if}
								</div>
								<div class="flex items-center gap-2">
									<span class="font-mono font-bold text-stone-900">£{Number(item.askingPrice).toFixed(2)}</span>
									<button
										type="button"
										onclick={() => bundleStore.remove(item.inventoryItemId)}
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
							<span class="font-mono font-semibold">£{basketSubtotal.toFixed(2)}</span>
						</div>
						<div class="flex justify-between text-stone-600">
							<span>{selectedShippingOption?.label || 'Postage'}</span>
							<span class="font-mono font-semibold">£{shippingAmount.toFixed(2)}</span>
						</div>
						<div class="flex justify-between border-t border-stone-200 pt-2.5 text-sm font-bold text-[#041E49]">
							<span>Total Payable</span>
							<span class="font-mono text-base">£{orderTotal.toFixed(2)}</span>
						</div>
					</div>

					{#if termsConfig?.requireTermsAcknowledgementOnInquiry}
						<label class="mt-4 flex cursor-pointer items-start gap-2.5 rounded-lg border border-stone-200 bg-stone-50 p-3 text-xs text-stone-700">
							<input type="checkbox" required bind:checked={termsAccepted} class="mt-0.5" />
							<span>
								I have read and agree to the <a href="/terms" target="_blank" class="font-semibold text-[#1976D2] underline">Terms &amp; Conditions</a>.
							</span>
						</label>
					{/if}

					<button
						type="submit"
						disabled={submitting || !meetsMinimum}
						class="mt-5 w-full rounded-lg bg-[#1976D2] px-5 py-3 text-sm font-bold text-white shadow-xs transition hover:bg-[#1565C0] disabled:opacity-50 cursor-pointer"
					>
						{#if submitting}
							Processing Order...
						{:else if !meetsMinimum}
							Add £{amountNeededToMeetMinimum.toFixed(2)} to reach minimum order
						{:else if selectedPaymentMethod === 'INVOICE'}
							Place Invoice Order (£{orderTotal.toFixed(2)})
						{:else}
							Proceed to {selectedPaymentMethod === 'PAYPAL' ? 'PayPal' : 'Stripe'} Payment (£{orderTotal.toFixed(2)})
						{/if}
					</button>
				</div>
			</div>
		</form>
	{/if}
</div>
