<!-- Copyright (C) 2026 Robert Scott -->
<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import { bundleStore } from '$lib/stores/bundleStore';
	import { formatNumismaticTitle, formatCurrency } from '$lib/utils/numismatics';
	import { COUNTRIES } from '$lib/constants/countries';
	import AddressForm from '$lib/components/AddressForm.svelte';

	let { data } = $props();
	const branding = $derived(data.storefront.branding);
	const shippingRates = $derived(data.storefront.shippingRates);
	const minimumBundleValue = $derived(Number(shippingRates?.minimumBundleValue ?? 0));
	const bundleSubtotal = $derived(
		$bundleStore.reduce((sum, item) => sum + (Number(item.askingPrice) || 0), 0)
	);
	const bundleMeetsMinimum = $derived(
		minimumBundleValue <= 0 || bundleSubtotal + 0.0001 >= minimumBundleValue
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

	interface OrderItem {
		id: string;
		inventoryItemId: string;
		sku: string | null;
		title: string;
		price: number;
		currency: string;
	}

	interface CustomerOrder {
		id: string;
		orderNumber: string;
		status: string;
		paymentMethod: string;
		subtotalAmount: number;
		shippingLabel: string;
		shippingAmount: number;
		taxAmount?: number;
		taxLabel?: string | null;
		totalAmount: number;
		currency: string;
		trackingNumber: string | null;
		createdAt: string;
		items: OrderItem[];
	}

	let customerOverride = $state<typeof data.customer>(null);
	const customer = $derived(customerOverride ?? data.customer);
	let addresses = $state<SavedAddress[]>([]);
	let orders = $state<CustomerOrder[]>([]);
	let expandedOrderIds = $state<Set<string>>(new Set());

	function toggleOrderExpanded(id: string) {
		const next = new Set(expandedOrderIds);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		expandedOrderIds = next;
	}

	function formatOrderDateTime(isoString: string): string {
		try {
			const d = new Date(isoString);
			if (isNaN(d.getTime())) return isoString.slice(0, 16).replace('T', ' ');
			const dateStr = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
			const timeStr = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
			return `${dateStr}, ${timeStr}`;
		} catch {
			return isoString;
		}
	}
	let paymentMethods = $state({
		enableStripe: false,
		enablePaypal: true,
		enableInvoice: true
	});

	let loading = $state(true);
	let statusMsg = $state('');
	let errorMsg = $state('');

	// Change password form
	let showPasswordForm = $state(false);
	let currentPassword = $state('');
	let newPassword = $state('');
	let confirmPassword = $state('');
	let changingPassword = $state(false);

	// New / edit address form
	let showAddressForm = $state(false);
	let addrId = $state('');
	let addrLabel = $state('Home');
	let addrRecipient = $state('');
	let addrLine1 = $state('');
	let addrLine2 = $state('');
	let addrCity = $state('');
	let addrCounty = $state('');
	let addrPostcode = $state('');
	let addrCountryCode = $state('GB');
	let addrDefault = $state(true);

	async function loadAccount() {
		loading = true;
		try {
			const res = await fetch('/api/account');
			if (res.status === 401) {
				await goto('/login?redirect=/account');
				return;
			}
			const payload = await res.json();
			if (res.ok) {
				customerOverride = payload.customer;
				addresses = payload.addresses || [];
				orders = payload.orders || [];
				if (payload.paymentMethods) {
					paymentMethods = payload.paymentMethods;
				}
			} else if (res.status === 403) {
				errorMsg = payload.message || 'Please verify your email address to access your account.';
			}
		} finally {
			loading = false;
		}
	}

	onMount(() => {
		if (!data.customer) {
			goto('/login?redirect=/account');
			return;
		}
		loadAccount();
	});

	function openAddAddress() {
		addrId = '';
		addrLabel = addresses.length === 0 ? 'Primary Delivery Address' : 'Delivery Address';
		addrRecipient = customer?.name || '';
		addrLine1 = '';
		addrLine2 = '';
		addrCity = '';
		addrCounty = '';
		addrPostcode = '';
		addrCountryCode = 'GB';
		addrDefault = addresses.length === 0;
		showAddressForm = true;
	}

	function openEditAddress(a: SavedAddress) {
		addrId = a.id;
		addrLabel = a.label;
		addrRecipient = a.recipientName;
		addrLine1 = a.line1;
		addrLine2 = a.line2 || '';
		addrCity = a.city;
		addrCounty = a.county || '';
		addrPostcode = a.postcode;
		addrCountryCode = a.countryCode;
		addrDefault = a.isDefault;
		showAddressForm = true;
	}

	async function handleSaveAddress(e: SubmitEvent) {
		e.preventDefault();
		errorMsg = '';
		statusMsg = '';
		const countryObj = COUNTRIES.find((c) => c.code === addrCountryCode) || COUNTRIES[0];
		const res = await fetch('/api/account/addresses', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				id: addrId || undefined,
				label: addrLabel,
				recipientName: addrRecipient,
				line1: addrLine1,
				line2: addrLine2,
				city: addrCity,
				county: addrCounty,
				postcode: addrPostcode,
				countryCode: countryObj.code,
				countryName: countryObj.name,
				isDefault: addrDefault
			})
		});
		const result = await res.json();
		if (!res.ok) {
			errorMsg = result.message || 'Could not save address.';
		} else {
			addresses = result.addresses || [];
			showAddressForm = false;
			statusMsg = 'Delivery address saved.';
		}
	}

	async function handleDeleteAddress(id: string) {
		if (!confirm('Are you sure you want to remove this delivery address?')) {
			return;
		}
		const res = await fetch(`/api/account/addresses?id=${encodeURIComponent(id)}`, {
			method: 'DELETE'
		});
		const result = await res.json();
		if (res.ok) {
			addresses = result.addresses || [];
		}
	}

	async function handleRequestInvoiceApproval() {
		errorMsg = '';
		statusMsg = '';
		const res = await fetch('/api/account', {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ action: 'REQUEST_INVOICE_APPROVAL' })
		});
		const result = await res.json();
		if (!res.ok) {
			errorMsg = result.message || 'Could not submit request.';
		} else {
			customerOverride = result.customer;
			statusMsg =
				'Your request for Pay by Invoice (Bank Transfer / Cheque / Postal Order) has been sent to the seller for approval.';
		}
	}

	async function handleChangePassword(e: SubmitEvent) {
		e.preventDefault();
		errorMsg = '';
		statusMsg = '';
		if (newPassword.length < 8) {
			errorMsg = 'New password must be at least 8 characters.';
			return;
		}
		if (newPassword !== confirmPassword) {
			errorMsg = 'New passwords do not match.';
			return;
		}
		changingPassword = true;
		try {
			const res = await fetch('/api/account', {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					action: 'CHANGE_PASSWORD',
					currentPassword,
					newPassword
				})
			});
			const result = await res.json();
			if (!res.ok) {
				errorMsg = result.message || 'Could not update password.';
			} else {
				currentPassword = '';
				newPassword = '';
				confirmPassword = '';
				showPasswordForm = false;
				statusMsg = 'Your password has been updated. Other active sessions have been signed out.';
			}
		} catch {
			errorMsg = 'Network error while updating password.';
		} finally {
			changingPassword = false;
		}
	}

	async function handleLogout() {
		await fetch('/api/auth/logout', { method: 'POST' });
		await invalidateAll();
		await goto('/');
	}

	function formatOrderStatus(status: string): { label: string; classes: string } {
		switch (status) {
			case 'PAID':
				return {
					label: 'Paid — Preparing for Dispatch',
					classes: 'bg-emerald-50 text-emerald-800 border-emerald-200'
				};
			case 'DISPATCHED':
				return {
					label: 'Dispatched',
					classes: 'bg-blue-50 text-blue-800 border-blue-200'
				};
			case 'AWAITING_PAYMENT':
				return {
					label: 'Invoice Order — Awaiting Payment',
					classes: 'bg-amber-50 text-amber-900 border-amber-200'
				};
			case 'CHECKOUT_LOCK':
				return {
					label: 'Checkout in Progress',
					classes: 'bg-stone-100 text-stone-700 border-stone-300'
				};
			case 'CANCELLED':
				return {
					label: 'Cancelled',
					classes: 'bg-stone-100 text-stone-500 border-stone-200'
				};
			default:
				return { label: status, classes: 'bg-stone-100 text-stone-700 border-stone-200' };
		}
	}
</script>

<svelte:head>
	<title>My User Account — {branding.storeName}</title>
</svelte:head>

<div class="mx-auto max-w-5xl space-y-6">
	<div class="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-stone-200 bg-white p-6 shadow-2xs">
		<div>
			<div class="flex items-center gap-2.5">
				<h1 class="text-xl font-bold text-store-header-text">
					{customer?.name || 'User Account'}
				</h1>
				{#if customer?.emailVerified}
					<span class="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
						Verified Email ✓
					</span>
				{:else}
					<a
						href="/login?redirect=/account"
						class="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-xs font-bold text-amber-900 hover:bg-amber-100"
					>
						Verify Email Address →
					</a>
				{/if}
			</div>
			<p class="mt-1 text-xs text-stone-500">{customer?.email}</p>
		</div>

		<div class="flex items-center gap-3">
			{#if $bundleStore.length > 0}
				{#if bundleMeetsMinimum}
					<a
						href="/checkout"
						class="rounded-lg bg-store-accent px-4 py-2 text-xs font-bold text-white shadow-2xs transition hover:bg-store-accent-dark"
					>
						Go to Checkout ({$bundleStore.length})
					</a>
				{:else}
					<button
						type="button"
						disabled
						aria-disabled="true"
						title="Minimum order is {formatCurrency(minimumBundleValue)}"
						class="rounded-lg bg-store-accent px-4 py-2 text-xs font-bold text-white shadow-2xs opacity-50 cursor-not-allowed"
					>
						Go to Checkout ({$bundleStore.length})
					</button>
				{/if}
			{/if}
			<button
				type="button"
				onclick={handleLogout}
				class="rounded-lg border border-stone-300 bg-white px-4 py-2 text-xs font-semibold text-stone-700 transition hover:bg-stone-100 cursor-pointer"
			>
				Sign Out
			</button>
		</div>
	</div>

	{#if statusMsg}
		<div class="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900">
			{statusMsg}
		</div>
	{/if}
	{#if errorMsg}
		<div class="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800">
			{errorMsg}
		</div>
	{/if}

	<div class="grid grid-cols-1 gap-6 lg:grid-cols-12">
		<!-- Left Column: Saved Addresses & Payment Methods -->
		<div class="space-y-6 lg:col-span-5">
			<!-- Saved Delivery Addresses -->
			<div class="rounded-2xl border border-stone-200 bg-white p-6 shadow-2xs">
				<div class="flex items-center justify-between">
					<h2 class="text-sm font-bold tracking-wide text-store-header-text uppercase">
						Saved Delivery Addresses
					</h2>
					<button
						type="button"
						onclick={openAddAddress}
						class="rounded-lg border border-store-accent px-3 py-1 text-xs font-bold text-store-accent transition hover:bg-store-surface-tint cursor-pointer"
					>
						+ Add Address
					</button>
				</div>

				{#if showAddressForm}
					<form onsubmit={handleSaveAddress} class="mt-4 space-y-3 rounded-xl border border-stone-200 bg-stone-50 p-4">
						<AddressForm
							bind:recipientName={addrRecipient}
							bind:line1={addrLine1}
							bind:line2={addrLine2}
							bind:city={addrCity}
							bind:county={addrCounty}
							bind:postcode={addrPostcode}
							bind:countryCode={addrCountryCode}
							idPrefix="addr"
							required={true}
						/>
						<label class="flex items-center gap-2 text-xs text-stone-700">
							<input type="checkbox" bind:checked={addrDefault} />
							<span>Set as default delivery address</span>
						</label>
						<div class="flex justify-end gap-2 pt-2">
							<button type="button" onclick={() => (showAddressForm = false)} class="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-600 cursor-pointer">
								Cancel
							</button>
							<button type="submit" class="rounded-lg bg-store-accent px-4 py-1.5 text-xs font-bold text-white cursor-pointer">
								Save Address
							</button>
						</div>
					</form>
				{/if}

				{#if addresses.length === 0 && !showAddressForm}
					<p class="mt-4 text-xs text-stone-500">
						No delivery address saved yet. Add one now so you never have to re-type your address at checkout.
					</p>
				{:else}
					<div class="mt-4 space-y-3">
						{#each addresses as addr (addr.id)}
							<div class="rounded-xl border {addr.isDefault ? 'border-store-accent/60 bg-store-chip-bg/30' : 'border-stone-200 bg-stone-50/50'} p-3.5 text-xs">
								<div class="flex items-center justify-between">
									<span class="font-bold text-stone-900">{addr.recipientName}</span>
									{#if addr.isDefault}
										<span class="rounded bg-store-accent px-2 py-0.5 text-[10px] font-bold text-white">Default</span>
									{/if}
								</div>
								<div class="mt-1 text-stone-600">
									{addr.line1}{#if addr.line2}, {addr.line2}{/if}<br />
									{addr.city}{#if addr.county}, {addr.county}{/if}, {addr.postcode}<br />
									{addr.countryName}
								</div>
								<div class="mt-2.5 flex gap-3 text-[11px] font-semibold">
									<button type="button" onclick={() => openEditAddress(addr)} class="text-store-accent hover:underline cursor-pointer">
										Edit
									</button>
									<button type="button" onclick={() => handleDeleteAddress(addr.id)} class="text-red-600 hover:underline cursor-pointer">
										Remove
									</button>
								</div>
							</div>
						{/each}
					</div>
				{/if}
			</div>

			<!-- Payment Preferences & Invoice Approval -->
			<div class="rounded-2xl border border-stone-200 bg-white p-6 shadow-2xs">
				<h2 class="text-sm font-bold tracking-wide text-store-header-text uppercase">
					Available Payment Methods
				</h2>
				<div class="mt-3 space-y-2.5 text-xs">
					{#if paymentMethods.enablePaypal}
						<div class="flex items-center justify-between rounded-lg border border-stone-200 bg-stone-50 px-3.5 py-2.5">
							<span class="font-semibold text-stone-800">PayPal Online Checkout</span>
							<span class="rounded bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">Enabled</span>
						</div>
					{/if}
					{#if paymentMethods.enableStripe}
						<div class="flex items-center justify-between rounded-lg border border-stone-200 bg-stone-50 px-3.5 py-2.5">
							<span class="font-semibold text-stone-800">Debit / Credit Card (Stripe)</span>
							<span class="rounded bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">Enabled</span>
						</div>
					{/if}
					{#if paymentMethods.enableInvoice}
						<div class="rounded-lg border border-stone-200 bg-stone-50 p-3.5">
							<div class="flex items-center justify-between">
								<span class="font-semibold text-stone-800">Pay by Invoice (Bank Transfer / Cheque / Postal Order)</span>
								{#if customer?.invoiceApproved}
									<span class="rounded bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">Approved ✓</span>
								{:else if customer?.invoiceRequested}
									<span class="rounded bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">Approval Pending</span>
								{:else}
									<span class="rounded bg-stone-200 px-2 py-0.5 text-[11px] font-medium text-stone-700">Requires Approval</span>
								{/if}
							</div>
							{#if !customer?.invoiceApproved && !customer?.invoiceRequested}
								<p class="mt-1.5 text-[11px] text-stone-600">
									Prefer to pay by Bank Transfer, Cheque, or Postal Order? Request approval below and the seller will enable Pay by Invoice on your account.
								</p>
								<button
									type="button"
									onclick={handleRequestInvoiceApproval}
									class="mt-2.5 rounded-lg border border-store-accent bg-white px-3.5 py-1.5 text-xs font-bold text-store-accent transition hover:bg-store-surface-tint cursor-pointer"
								>
									Request Pay by Invoice Approval
								</button>
							{/if}
						</div>
					{/if}
				</div>
			</div>

			<!-- Account Security / Change Password -->
			<div class="rounded-2xl border border-stone-200 bg-white p-6 shadow-2xs">
				<div class="flex items-center justify-between">
					<h2 class="text-sm font-bold tracking-wide text-store-header-text uppercase">
						Account Security
					</h2>
					<button
						type="button"
						onclick={() => {
							showPasswordForm = !showPasswordForm;
							errorMsg = '';
						}}
						class="rounded-lg border border-stone-300 bg-white px-3 py-1 text-xs font-semibold text-stone-700 transition hover:bg-stone-50 cursor-pointer"
					>
						{showPasswordForm ? 'Cancel' : 'Change Password'}
					</button>
				</div>

				{#if showPasswordForm}
					<form onsubmit={handleChangePassword} class="mt-4 space-y-3 rounded-xl border border-stone-200 bg-stone-50 p-4">
						<div>
							<label for="acct-cur-pw" class="block text-xs font-medium text-stone-700">
								Current Password
							</label>
							<input
								id="acct-cur-pw"
								type="password"
								required
								autocomplete="current-password"
								bind:value={currentPassword}
								class="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs"
							/>
						</div>
						<div>
							<label for="acct-new-pw" class="block text-xs font-medium text-stone-700">
								New Password (min. 8 characters)
							</label>
							<input
								id="acct-new-pw"
								type="password"
								required
								minlength="8"
								autocomplete="new-password"
								bind:value={newPassword}
								class="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs"
							/>
						</div>
						<div>
							<label for="acct-cfm-pw" class="block text-xs font-medium text-stone-700">
								Confirm New Password
							</label>
							<input
								id="acct-cfm-pw"
								type="password"
								required
								minlength="8"
								autocomplete="new-password"
								bind:value={confirmPassword}
								class="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs"
							/>
						</div>
						<button
							type="submit"
							disabled={changingPassword}
							class="w-full rounded-lg bg-store-accent px-4 py-2 text-xs font-bold text-white shadow-2xs transition hover:bg-store-accent-dark disabled:opacity-50 cursor-pointer"
						>
							{changingPassword ? 'Updating Password...' : 'Update Password'}
						</button>
					</form>
				{:else}
					<p class="mt-2 text-xs text-stone-500">
						Update your password at any time. Changing your password automatically signs out other devices.
					</p>
				{/if}
			</div>
		</div>

		<!-- Right Column: Order History -->
		<div class="lg:col-span-7">
			<div class="rounded-2xl border border-stone-200 bg-white p-6 shadow-2xs">
				<h2 class="text-sm font-bold tracking-wide text-store-header-text uppercase">
					My Orders ({orders.length})
				</h2>

				{#if loading}
					<p class="mt-4 text-xs text-stone-500">Loading your orders...</p>
				{:else if orders.length === 0}
					<div class="mt-4 rounded-xl border border-stone-200/80 bg-stone-50 p-6 text-center text-xs text-stone-500">
						You haven't placed any orders yet. Browse the <a href="/" class="font-semibold text-store-accent underline">catalog</a> to get started.
					</div>
				{:else}
					<div class="mt-4 space-y-3">
						{#each orders as ord (ord.id)}
							{@const badge = formatOrderStatus(ord.status)}
							{@const isExpanded = expandedOrderIds.has(ord.id)}
							<div class="overflow-hidden rounded-xl border border-stone-200 transition-colors {isExpanded ? 'bg-stone-50/50' : 'bg-white'}">
								<!-- Collapsed Summary Header Row -->
								<div class="flex w-full items-center justify-between gap-3 p-4 transition hover:bg-stone-50">
									<button
										type="button"
										onclick={() => toggleOrderExpanded(ord.id)}
										aria-expanded={isExpanded}
										class="flex flex-1 flex-wrap items-center gap-2.5 text-left cursor-pointer"
									>
										<span class="font-mono text-sm font-bold text-store-header-text">{ord.orderNumber}</span>
										<span class="text-xs text-stone-500">
											{formatOrderDateTime(ord.createdAt)}
										</span>
										<span class="rounded-full border px-2.5 py-0.5 text-xs font-semibold {badge.classes}">
											{badge.label}
										</span>
									</button>

									<div class="flex items-center gap-3 shrink-0">
										<a
											href="/account/orders/{ord.orderNumber}/invoice"
											target="_blank"
											rel="noopener noreferrer"
											class="inline-flex items-center gap-1 rounded-md border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold text-stone-700 shadow-xs hover:border-stone-400 hover:bg-stone-50"
										>
											<svg class="h-3.5 w-3.5 text-stone-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
												<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
											</svg>
											Invoice
										</a>
										<button
											type="button"
											onclick={() => toggleOrderExpanded(ord.id)}
											aria-label="Toggle order details"
											aria-expanded={isExpanded}
											class="inline-flex items-center gap-2 cursor-pointer"
										>
											<span class="font-mono text-sm font-bold text-stone-900">{formatCurrency(ord.totalAmount, ord.currency)}</span>
											<svg
												class="h-4 w-4 text-stone-400 transition-transform duration-200 {isExpanded ? 'rotate-180 text-store-header-text' : ''}"
												fill="none"
												viewBox="0 0 24 24"
												stroke="currentColor"
											>
												<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" />
											</svg>
										</button>
									</div>
								</div>

								<!-- Expanded Order Details -->
								{#if isExpanded}
									<div class="border-t border-stone-200 bg-white p-4">
										<div class="divide-y divide-stone-100 text-xs">
											{#each ord.items as item (item.id)}
												<div class="flex items-center justify-between py-1.5">
													<div class="min-w-0 pr-2">
														<span class="font-medium text-stone-800">{formatNumismaticTitle(item.title) || item.title}</span>
														{#if item.sku}
															<span class="ml-1 font-mono text-[10px] text-stone-400">#{item.sku}</span>
														{/if}
													</div>
													<span class="font-mono font-semibold text-stone-900 shrink-0">{formatCurrency(item.price, item.currency || ord.currency)}</span>
												</div>
											{/each}
										</div>

										<div class="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-3 text-xs text-stone-600">
											<div>
												<span>Payment: <strong>{ord.paymentMethod}</strong></span>
												<span class="mx-1.5">•</span>
												<span>Shipping: {ord.shippingLabel} ({formatCurrency(ord.shippingAmount, ord.currency)})</span>
												{#if (ord.taxAmount ?? 0) > 0}
													<span class="mx-1.5">•</span>
													<span>{ord.taxLabel || 'Tax'}: {formatCurrency(ord.taxAmount ?? 0, ord.currency)}</span>
												{/if}
												{#if ord.trackingNumber}
													<div class="mt-1 font-medium text-blue-800">
														Tracking Reference: <span class="font-mono">{ord.trackingNumber}</span>
													</div>
												{/if}
											</div>
											<div class="flex items-center gap-3">
												<div class="text-xs text-stone-600">
													Subtotal: <span class="font-mono">{formatCurrency(ord.subtotalAmount, ord.currency)}</span>
												</div>
												<a
													href="/account/orders/{ord.orderNumber}/invoice"
													target="_blank"
													rel="noopener noreferrer"
													class="inline-flex items-center gap-1 font-semibold text-xs text-store-accent hover:underline"
												>
													View / Print Commercial Invoice →
												</a>
											</div>
										</div>
									</div>
								{/if}
							</div>
						{/each}
					</div>
				{/if}
			</div>
		</div>
	</div>
</div>
