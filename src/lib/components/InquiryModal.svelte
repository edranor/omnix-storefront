<!-- Copyright (C) 2026 Robert Scott -->
<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
	import { page } from '$app/state';
	import type { ShippingRateConfig, ShippingRateOption } from '$lib/server/db';
	import type { BundleSelectionItem } from '$lib/stores/bundleStore';
	import { formatNumismaticTitle } from '$lib/utils/numismatics';

	const DEFAULT_OPTIONS: ShippingRateOption[] = [
		{ id: 'uk_1st', label: 'Royal Mail 1st Class (UK only)', amount: 1.25 },
		{ id: 'uk_signed', label: 'Royal Mail Signed For (UK only)', amount: 2.95 },
		{ id: 'europe', label: 'Royal Mail (Europe)', amount: 4.0 },
		{ id: 'row', label: 'Royal Mail (Rest of the World)', amount: 6.0 }
	];

	const DEFAULT_RESTRICTED_NOTICE =
		'Unfortunately I can no longer because of losses in the post send items to Russia unless it is clearly understood that the buyer stands all losses.';

	const PAYMENT_METHODS = [
		{ id: 'CHEQUE', label: 'Cheque' },
		{ id: 'POSTAL_ORDER', label: 'Postal Order' },
		{ id: 'BACS', label: 'Bank Transfer / BACS' }
	] as const;

	interface Props {
		open: boolean;
		mode?: 'PURCHASE' | 'QUESTION';
		inventoryItemId: string;
		itemTitle: string;
		sku?: string;
		itemPrice?: number;
		currency?: string;
		customer?: { id: string; email: string; name: string; emailVerified: boolean; invoiceApproved?: boolean } | null;
		shippingRates?: ShippingRateConfig;
		requireTermsAck: boolean;
		bundleItems?: BundleSelectionItem[];
		onRemoveBundleItem?: (inventoryItemId: string) => void;
		onClose: () => void;
		onReserved?: (reservedAt: string, holdDurationDays: number) => void;
	}

	let {
		open,
		mode = 'QUESTION',
		inventoryItemId,
		itemTitle,
		sku,
		itemPrice = 0,
		currency = 'GBP',
		customer,
		shippingRates,
		requireTermsAck,
		bundleItems,
		onRemoveBundleItem,
		onClose,
		onReserved
	}: Props = $props();

	const hasBundle = $derived(Array.isArray(bundleItems) && bundleItems.length > 0);
	const effectiveBundleItems = $derived<BundleSelectionItem[]>(
		hasBundle
			? bundleItems!
			: [
					{
						inventoryItemId,
						listingId: inventoryItemId,
						sku,
						title: itemTitle,
						askingPrice: Number(itemPrice),
						currency
					}
				]
	);

	const effectiveItemPrice = $derived(
		hasBundle
			? effectiveBundleItems.reduce((sum, b) => sum + Number(b.askingPrice || 0), 0)
			: Number(itemPrice)
	);

	const minimumBundleValue = $derived(
		typeof shippingRates?.minimumBundleValue === 'number' && shippingRates.minimumBundleValue > 0
			? shippingRates.minimumBundleValue
			: 0
	);

	const isBelowMinimumOrder = $derived(
		mode === 'PURCHASE' && minimumBundleValue > 0 && effectiveItemPrice + 0.0001 < minimumBundleValue
	);

	const shippingOptions = $derived<ShippingRateOption[]>(
		shippingRates?.options && shippingRates.options.length > 0
			? shippingRates.options
			: DEFAULT_OPTIONS
	);

	const restrictedDestinationNotice = $derived(
		shippingRates?.restrictedDestinationNotice ?? DEFAULT_RESTRICTED_NOTICE
	);

	const BUYER_PROFILE_KEY = 'omnix_buyer_profile_v1';

	let senderName = $state('');
	let senderEmail = $state('');
	let postalAddress = $state('');
	let paymentMethod = $state<string>('CHEQUE');
	let selectedShippingId = $state<string>('');
	let message = $state('');
	let termsAccepted = $state(false);
	let rememberDetails = $state(true);
	let websiteUrl = $state('');
	let submitting = $state(false);
	let errorMsg = $state('');
	let submitted = $state(false);
	let reservedAt = $state('');
	let holdDurationDays = $state(7);

	const effectiveCustomer = $derived(customer || page.data?.customer);

	$effect(() => {
		if (open) {
			if (effectiveCustomer) {
				senderName = effectiveCustomer.name || '';
				senderEmail = effectiveCustomer.email || '';
			} else if (typeof window !== 'undefined') {
				try {
					const raw = window.localStorage.getItem(BUYER_PROFILE_KEY);
					if (raw) {
						const saved = JSON.parse(raw);
						if (!senderName && saved.senderName) senderName = saved.senderName;
						if (!senderEmail && saved.senderEmail) senderEmail = saved.senderEmail;
						if (!postalAddress && saved.postalAddress) postalAddress = saved.postalAddress;
						if (saved.paymentMethod) paymentMethod = saved.paymentMethod;
						if (saved.selectedShippingId) selectedShippingId = saved.selectedShippingId;
					}
				} catch {
					// Ignore storage access errors
				}
			}
		}
	});

	function handleKeydown(e: KeyboardEvent) {
		if (open && e.key === 'Escape') {
			resetAndClose();
		}
	}

	$effect(() => {
		if (shippingOptions.length > 0 && !shippingOptions.some((o) => o.id === selectedShippingId)) {
			selectedShippingId = shippingOptions[0].id;
		}
	});

	const selectedShippingOption = $derived(
		shippingOptions.find((o) => o.id === selectedShippingId) || shippingOptions[0] || DEFAULT_OPTIONS[0]
	);

	const postageAmount = $derived(selectedShippingOption ? Number(selectedShippingOption.amount) : 1.25);
	const totalPayable = $derived(effectiveItemPrice + postageAmount);

	function formatPrice(amount: number, curr: string = currency): string {
		const symbols: Record<string, string> = { GBP: '£', USD: '$', EUR: '€' };
		const sym = symbols[curr] || `${curr} `;
		return `${sym}${amount.toFixed(2)}`;
	}

	function formatHoldTimeRemaining(isoTimestamp?: string, durationDays: number = 7): string {
		if (!isoTimestamp) return `${durationDays} days remaining`;
		const startMs = new Date(isoTimestamp).getTime();
		if (isNaN(startMs)) return `${durationDays} days remaining`;
		const expiresMs = startMs + durationDays * 24 * 60 * 60 * 1000;
		const remainingMs = Math.max(0, expiresMs - Date.now());
		if (remainingMs <= 0) return 'Expiring soon';

		const totalHours = Math.ceil(remainingMs / (60 * 60 * 1000));
		const days = Math.floor(totalHours / 24);
		const hours = totalHours % 24;

		if (days > 0) {
			if (hours === 0) {
				return `${days} ${days === 1 ? 'day' : 'days'} remaining`;
			}
			return `${days} ${days === 1 ? 'day' : 'days'}, ${hours} ${hours === 1 ? 'hour' : 'hours'} remaining`;
		}
		if (remainingMs < 60 * 60 * 1000) {
			const mins = Math.max(1, Math.ceil(remainingMs / 60_000));
			return `${mins} ${mins === 1 ? 'minute' : 'minutes'} remaining`;
		}
		return `${totalHours} ${totalHours === 1 ? 'hour' : 'hours'} remaining`;
	}

	async function handleSubmit(e: SubmitEvent) {
		e.preventDefault();
		errorMsg = '';

		if (requireTermsAck && !termsAccepted) {
			errorMsg = "Please confirm that you have read and agree to the seller's Terms & Conditions.";
			return;
		}

		const emailTrimmed = senderEmail.trim().toLowerCase();
		const emailPattern = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;
		if (!emailPattern.test(emailTrimmed)) {
			errorMsg = 'Please enter a valid email address (for example: name@domain.co.uk).';
			return;
		}

		const isPurchase = mode === 'PURCHASE';
		if (isPurchase && isBelowMinimumOrder) {
			errorMsg = `Minimum order value is ${formatPrice(minimumBundleValue)}. Please add more items to your basket.`;
			return;
		}
		if (isPurchase && !postalAddress.trim()) {
			errorMsg = 'Please enter your postal delivery address.';
			return;
		}

		submitting = true;
		try {
			if (typeof window !== 'undefined') {
				try {
					if (rememberDetails) {
						window.localStorage.setItem(
							BUYER_PROFILE_KEY,
							JSON.stringify({
								senderName: senderName.trim(),
								senderEmail: emailTrimmed,
								postalAddress: postalAddress.trim(),
								paymentMethod,
								selectedShippingId
							})
						);
					} else {
						window.localStorage.removeItem(BUYER_PROFILE_KEY);
					}
				} catch {
					// Ignore storage errors
				}
			}

			const primaryId = effectiveBundleItems[0]?.inventoryItemId || inventoryItemId;
			const payload = isPurchase
				? {
						inventoryItemId: primaryId,
						inquiryType: 'PURCHASE',
						senderName,
						senderEmail: emailTrimmed,
						postalAddress,
						paymentMethod,
						shippingZone: selectedShippingOption.id,
						agreedPrice: effectiveItemPrice,
						postageAmount,
						bundleItems: effectiveBundleItems.map((b) => ({
							inventoryItemId: b.inventoryItemId,
							sku: b.sku,
							title: b.title,
							askingPrice: Number(b.askingPrice)
						})),
						message: message.trim(),
						termsAccepted,
						websiteUrl
					}
				: {
						inventoryItemId: primaryId,
						inquiryType: 'QUESTION',
						senderName,
						senderEmail: emailTrimmed,
						message,
						termsAccepted,
						websiteUrl
					};

			const res = await fetch('/api/inquiries', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(payload)
			});
			const data = await res.json();
			if (!res.ok) {
				errorMsg = data.message || 'Unable to submit request.';
			} else {
				submitted = true;
				reservedAt = data.reservedAt || data.timestamp || new Date().toISOString();
				holdDurationDays = typeof data.holdDurationDays === 'number' ? data.holdDurationDays : 7;
				if (isPurchase && onReserved) {
					onReserved(reservedAt, holdDurationDays);
				}
			}
		} catch {
			errorMsg = 'Network error while submitting request.';
		} finally {
			submitting = false;
		}
	}

	function resetAndClose() {
		submitted = false;
		reservedAt = '';
		errorMsg = '';
		onClose();
	}
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open}
	<div
		class="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-stone-950/70 p-4 backdrop-blur-xs"
		role="dialog"
		aria-modal="true"
		aria-labelledby="inquiry-modal-title"
	>
		<div class="my-auto w-full max-w-xl rounded-2xl border border-stone-200 bg-white p-6 shadow-2xl max-h-[92vh] overflow-y-auto">
			<div class="flex items-start justify-between gap-4 border-b border-stone-200 pb-4">
				<div>
					<h2 id="inquiry-modal-title" class="text-base font-bold text-store-header-text">
						{mode === 'PURCHASE'
							? effectiveBundleItems.length > 1
								? `Direct Purchase Basket (${effectiveBundleItems.length} items)`
								: 'Direct Purchase'
							: 'Ask Seller a Question'}
					</h2>
					<p class="mt-0.5 text-xs text-stone-500">
						{#if effectiveBundleItems.length > 1}
							<span>{effectiveBundleItems.length} selected items • Combined postage</span>
						{:else}
							{itemTitle}
							{#if sku}
								<span class="ml-1 font-mono font-semibold text-stone-700">({sku})</span>
							{/if}
						{/if}
					</p>
				</div>
				<button
					type="button"
					onclick={resetAndClose}
					class="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
					aria-label="Close modal"
				>
					✕
				</button>
			</div>

			{#if submitted}
				{#if mode === 'PURCHASE'}
					<div class="mt-5 rounded-xl border border-amber-200 bg-amber-50/90 p-5 text-stone-900 space-y-3">
						<div class="flex flex-wrap items-center justify-between gap-2">
							<div class="flex items-center gap-2">
								<span class="rounded bg-amber-600 px-2 py-0.5 text-[11px] font-bold tracking-wider text-white uppercase">
									ON HOLD
								</span>
								<h3 class="font-bold text-amber-950">
									{effectiveBundleItems.length > 1
										? `${effectiveBundleItems.length} items on hold pending purchase completion`
										: 'Item on hold pending purchase completion'}
								</h3>
							</div>
							<span class="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">
								On hold: {formatHoldTimeRemaining(reservedAt, holdDurationDays)}
							</span>
						</div>
						<p class="text-sm text-stone-700 leading-relaxed">
							The seller will send payment details to
							<span class="font-semibold">{senderEmail}</span>.
						</p>
						<div class="rounded-lg border border-amber-200/80 bg-white p-3.5 text-xs space-y-1.5">
							<div class="flex justify-between text-stone-600">
								<span>{effectiveBundleItems.length > 1 ? `Items Subtotal (${effectiveBundleItems.length} items):` : 'Item Price:'}</span>
								<span class="font-medium text-stone-900">{formatPrice(effectiveItemPrice)}</span>
							</div>
							<div class="flex justify-between text-stone-600">
								<span>Shipping ({selectedShippingOption.label}):</span>
								<span class="font-medium text-stone-900">{formatPrice(postageAmount)}</span>
							</div>
							<div class="flex justify-between border-t border-stone-200 pt-1.5 text-sm font-bold text-store-header-text">
								<span>Total Payable:</span>
								<span>{formatPrice(totalPayable)}</span>
							</div>
							<div class="pt-1 text-[11px] text-stone-500">
								Payment Method: <strong class="text-stone-700">{PAYMENT_METHODS.find((m) => m.id === paymentMethod)?.label || paymentMethod}</strong>
							</div>
						</div>
						<button
							type="button"
							onclick={resetAndClose}
							class="mt-2 rounded-lg bg-store-header-text px-4 py-2 text-sm font-semibold text-white hover:bg-store-accent-dark"
						>
							Return to Catalog
						</button>
					</div>
				{:else}
					<div class="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900">
						<h3 class="font-semibold">Question Sent</h3>
						<p class="mt-1 text-sm">
							Your question has been sent to the seller, who will reply directly to
							<span class="font-medium">{senderEmail}</span>.
						</p>
						<button
							type="button"
							onclick={resetAndClose}
							class="mt-4 rounded-lg bg-emerald-800 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700"
						>
							Return to Listing
						</button>
					</div>
				{/if}
			{:else if !effectiveCustomer || !effectiveCustomer.emailVerified}
				<div class="mt-5 rounded-xl border border-store-chip-border bg-store-chip-bg/70 p-5 text-xs text-store-header-text">
					<div class="font-bold text-sm">Verified User Account Required</div>
					<p class="mt-1.5 leading-relaxed text-stone-600">
						{mode === 'PURCHASE'
							? 'Please sign in with your verified User Account before placing a purchase hold.'
							: 'To protect the store against automated spam, please sign in with your verified User Account before sending an enquiry about this item.'}
					</p>
					<div class="mt-4 flex gap-3">
						<a
							href="/login?redirect={encodeURIComponent(page.url.pathname)}"
							class="rounded-lg bg-store-accent px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-store-accent-dark"
						>
							Sign In / Create User Account →
						</a>
						<button
							type="button"
							onclick={resetAndClose}
							class="rounded-lg border border-stone-300 bg-white px-3.5 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100"
						>
							Cancel
						</button>
					</div>
				</div>
			{:else if mode === 'PURCHASE' && !effectiveCustomer.invoiceApproved}
				<div class="mt-5 rounded-xl border border-amber-200 bg-amber-50/90 p-5 text-xs text-amber-950">
					<div class="font-bold text-sm">Invoice Approval Required for Direct Holds</div>
					<p class="mt-1.5 leading-relaxed text-stone-700">
						Offline reserve holds require Pay by Invoice approval on your account. You can check out immediately online or request Invoice approval from your account page.
					</p>
					<div class="mt-4 flex flex-wrap gap-3">
						<a
							href="/checkout"
							class="rounded-lg bg-store-accent px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-store-accent-dark"
						>
							Proceed to Checkout →
						</a>
						<a
							href="/account"
							class="rounded-lg border border-stone-300 bg-white px-3.5 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100"
						>
							Manage Account
						</a>
					</div>
				</div>
			{:else if mode === 'PURCHASE'}
				<form onsubmit={handleSubmit} class="mt-4 space-y-4">
					{#if errorMsg}
						<div class="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
							{errorMsg}
						</div>
					{/if}

					{#if hasBundle || effectiveBundleItems.length > 1}
						<div class="rounded-xl border border-stone-200 bg-stone-50/80 p-3">
							<div class="flex items-center justify-between text-xs font-semibold text-stone-700 mb-2">
								<span>Basket Items ({effectiveBundleItems.length})</span>
								<span class="font-mono text-store-header-text">{formatPrice(effectiveItemPrice)}</span>
							</div>
							<div class="max-h-36 overflow-y-auto divide-y divide-stone-200/70 pr-1">
								{#each effectiveBundleItems as bItem (bItem.inventoryItemId)}
									<div class="flex items-center justify-between gap-2 py-1.5 text-xs">
										<div class="min-w-0 truncate">
											<span class="font-medium text-stone-800">{formatNumismaticTitle(bItem.title) || bItem.title}</span>
											{#if bItem.sku}
												<span class="ml-1 font-mono text-[11px] text-stone-500">({bItem.sku})</span>
											{/if}
										</div>
										<div class="flex items-center gap-2 shrink-0">
											<span class="font-mono font-semibold text-stone-900">{formatPrice(bItem.askingPrice, bItem.currency || currency)}</span>
											{#if onRemoveBundleItem && effectiveBundleItems.length > 1}
												<button
													type="button"
													onclick={() => onRemoveBundleItem(bItem.inventoryItemId)}
													class="rounded px-1.5 py-0.5 text-[11px] font-semibold text-stone-400 hover:bg-red-50 hover:text-red-600"
													title="Remove from basket"
													aria-label="Remove {bItem.title} from basket"
												>
													✕
												</button>
											{/if}
										</div>
									</div>
								{/each}
							</div>
						</div>
					{/if}

					{#if isBelowMinimumOrder}
						<div class="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
							<strong class="font-semibold">Minimum Order Value ({formatPrice(minimumBundleValue)}):</strong>
							Your current basket totals <strong>{formatPrice(effectiveItemPrice)}</strong>. Please add
							<strong>{formatPrice(Math.max(0, minimumBundleValue - effectiveItemPrice))}</strong> more to your basket before completing a direct purchase.
						</div>
					{/if}

					<div class="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
						<div>
							<label for="order-name" class="block text-xs font-semibold text-stone-700">
								Buyer Name
							</label>
							<input
								id="order-name"
								type="text"
								required
								bind:value={senderName}
								placeholder="Your full name"
								class="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-store-accent focus:outline-none focus:ring-1 focus:ring-store-accent"
							/>
						</div>

						<div>
							<label for="order-email" class="block text-xs font-semibold text-stone-700">
								Email Address
							</label>
							<input
								id="order-email"
								type="email"
								required
								bind:value={senderEmail}
								placeholder="your.email@example.com"
								class="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-store-accent focus:outline-none focus:ring-1 focus:ring-store-accent"
							/>
						</div>
					</div>

					<div>
						<label for="order-address" class="block text-xs font-semibold text-stone-700">
							Postal Delivery Address
						</label>
						<textarea
							id="order-address"
							rows="3"
							required
							bind:value={postalAddress}
							placeholder="Full recipient name, street address, city/town, postcode, and country..."
							class="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-store-accent focus:outline-none focus:ring-1 focus:ring-store-accent"
						></textarea>
					</div>

					<!-- Payment Method Selector -->
					<div>
						<span class="block text-xs font-semibold text-stone-700">
							Payment Method
						</span>
						<div class="mt-1.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
							{#each PAYMENT_METHODS as pm}
								<label
									class="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition {paymentMethod === pm.id
										? 'border-store-accent bg-store-chip-bg font-semibold text-store-header-text'
										: 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'}"
								>
									<input
										type="radio"
										name="paymentMethod"
										value={pm.id}
										bind:group={paymentMethod}
										class="h-3.5 w-3.5 text-store-accent focus:ring-store-accent"
									/>
									<span>{pm.label}</span>
								</label>
							{/each}
						</div>
					</div>

					<!-- Shipping Rate Radio Options -->
					<div>
						<span class="block text-xs font-semibold text-stone-700">
							Shipping &amp; Postage Rate
						</span>
						<div class="mt-1.5 space-y-1.5">
							{#each shippingOptions as opt (opt.id)}
								<label
									class="flex cursor-pointer items-center justify-between rounded-lg border px-3.5 py-2 text-xs transition {selectedShippingId === opt.id
										? 'border-store-accent bg-store-chip-bg font-semibold text-store-header-text'
										: 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'}"
								>
									<div class="flex items-center gap-2.5">
										<input
											type="radio"
											name="shippingZone"
											value={opt.id}
											bind:group={selectedShippingId}
											class="h-3.5 w-3.5 text-store-accent focus:ring-store-accent"
										/>
										<span>{opt.label}</span>
									</div>
									<span class="font-mono font-semibold">{formatPrice(opt.amount)}</span>
								</label>
							{/each}
						</div>
					</div>

					<!-- Live Total Payable Summary -->
					<div class="rounded-xl border border-store-chip-border bg-store-surface-tint p-3.5 space-y-1.5">
						<div class="flex items-center justify-between text-xs text-stone-600">
							<span>
								{effectiveBundleItems.length > 1
									? `Items Subtotal (${effectiveBundleItems.length} items)`
									: `Item Price${sku ? ` (${sku})` : ''}`}
							</span>
							<span class="font-mono font-medium text-stone-800">{formatPrice(effectiveItemPrice)}</span>
						</div>
						<div class="flex items-center justify-between text-xs text-stone-600">
							<span>Postage ({selectedShippingOption.label})</span>
							<span class="font-mono font-medium text-stone-800">{formatPrice(postageAmount)}</span>
						</div>
						<div class="flex items-center justify-between border-t border-store-chip-border pt-2 text-sm font-bold text-store-header-text">
							<span>Total Payable</span>
							<span class="font-mono text-base">{formatPrice(totalPayable)}</span>
						</div>
					</div>

					<!-- Russia Postal-Loss Disclaimer -->
					{#if restrictedDestinationNotice}
						<div class="rounded-lg border border-amber-200/90 bg-amber-50/80 px-3.5 py-2.5 text-[11px] leading-relaxed text-amber-900">
							<strong class="font-semibold">Postal Notice:</strong> {restrictedDestinationNotice}
						</div>
					{/if}

					<!-- Optional Order Notes -->
					<div>
						<label for="order-notes" class="block text-xs font-medium text-stone-600">
							Order Notes <span class="text-stone-400">(Optional)</span>
						</label>
						<input
							id="order-notes"
							type="text"
							bind:value={message}
							placeholder="Any special dispatch notes or combined order references..."
							class="mt-1 w-full rounded-lg border border-stone-300 px-3 py-1.5 text-xs focus:border-store-accent focus:outline-none focus:ring-1 focus:ring-store-accent"
						/>
					</div>

					<!-- Honeypot field (hidden from real users) -->
					<div class="hidden" aria-hidden="true">
						<label for="order-website">Website</label>
						<input id="order-website" type="text" tabindex="-1" autocomplete="off" bind:value={websiteUrl} />
					</div>

					<label class="flex items-center gap-2 text-xs text-stone-600">
						<input
							type="checkbox"
							bind:checked={rememberDetails}
							class="h-3.5 w-3.5 rounded border-stone-300 text-store-accent focus:ring-store-accent"
						/>
						<span>Remember my name, email, and delivery address on this device for future orders</span>
					</label>

					{#if requireTermsAck}
						<label class="flex items-start gap-2.5 rounded-lg border border-stone-200 bg-stone-50 p-3 text-xs text-stone-700">
							<input
								type="checkbox"
								required
								bind:checked={termsAccepted}
								class="mt-0.5 h-4 w-4 rounded border-stone-300 text-store-accent focus:ring-store-accent"
							/>
							<span>
								I have read and agree to the seller's
								<a href="/terms" target="_blank" rel="noopener noreferrer" class="font-medium text-stone-800 underline hover:text-stone-600">
									Terms &amp; Conditions
								</a>.
							</span>
						</label>
					{/if}

					<div class="flex items-center justify-end gap-3 pt-1">
						<button
							type="button"
							onclick={resetAndClose}
							class="rounded-lg border border-stone-300 px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100"
						>
							Cancel
						</button>
						<button
							type="submit"
							disabled={submitting || isBelowMinimumOrder}
							class="rounded-lg bg-store-accent px-5 py-2.5 text-xs font-bold text-white shadow-2xs transition hover:bg-store-accent-dark disabled:opacity-50 disabled:cursor-not-allowed"
						>
							{submitting ? 'Submitting Order...' : `Complete Direct Purchase (${formatPrice(totalPayable)})`}
						</button>
					</div>
				</form>
			{:else}
				<!-- Lightweight Ask Seller a Question Modal -->
				<form onsubmit={handleSubmit} class="mt-4 space-y-4">
					{#if errorMsg}
						<div class="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
							{errorMsg}
						</div>
					{/if}

					{#if page.data?.customer}
						<div class="rounded-lg border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-xs text-stone-700">
							Sending as verified user: <strong>{page.data.customer.name}</strong> ({page.data.customer.email})
						</div>
					{:else}
						<div>
							<label for="inq-name" class="block text-xs font-medium text-stone-700">
								Your Name
							</label>
							<input
								id="inq-name"
								type="text"
								required
								bind:value={senderName}
								placeholder="Your full name"
								class="mt-1 w-full rounded-lg border border-stone-300 px-3.5 py-2 text-sm focus:border-store-accent focus:outline-none focus:ring-1 focus:ring-store-accent"
							/>
						</div>

						<div>
							<label for="inq-email" class="block text-xs font-medium text-stone-700">
								Email Address
							</label>
							<input
								id="inq-email"
								type="email"
								required
								bind:value={senderEmail}
								placeholder="your.email@example.com"
								class="mt-1 w-full rounded-lg border border-stone-300 px-3.5 py-2 text-sm focus:border-store-accent focus:outline-none focus:ring-1 focus:ring-store-accent"
							/>
						</div>
					{/if}

					<div>
						<label for="inq-message" class="block text-xs font-medium text-stone-700">
							Your Question
						</label>
						<textarea
							id="inq-message"
							rows="4"
							required
							bind:value={message}
							placeholder={sku ? `I have a question about ${itemTitle} (${sku})...` : `I have a question about ${itemTitle}...`}
							class="mt-1 w-full rounded-lg border border-stone-300 px-3.5 py-2 text-sm focus:border-store-accent focus:outline-none focus:ring-1 focus:ring-store-accent"
						></textarea>
					</div>

					<!-- Honeypot field (hidden from real users) -->
					<div class="hidden" aria-hidden="true">
						<label for="inq-website">Website</label>
						<input id="inq-website" type="text" tabindex="-1" autocomplete="off" bind:value={websiteUrl} />
					</div>

					<label class="flex items-center gap-2 text-xs text-stone-600">
						<input
							type="checkbox"
							bind:checked={rememberDetails}
							class="h-3.5 w-3.5 rounded border-stone-300 text-store-accent focus:ring-store-accent"
						/>
						<span>Remember my name and email on this device</span>
					</label>

					{#if requireTermsAck}
						<label class="flex items-start gap-2.5 rounded-lg border border-stone-200 bg-stone-50 p-3 text-xs text-stone-700">
							<input
								type="checkbox"
								required
								bind:checked={termsAccepted}
								class="mt-0.5 h-4 w-4 rounded border-stone-300 text-store-accent focus:ring-store-accent"
							/>
							<span>
								I have read and agree to the seller's
								<a href="/terms" target="_blank" rel="noopener noreferrer" class="font-medium text-stone-800 underline hover:text-stone-600">
									Terms &amp; Conditions
								</a>.
							</span>
						</label>
					{/if}

					<div class="flex items-center justify-end gap-3 pt-2">
						<button
							type="button"
							onclick={resetAndClose}
							class="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
						>
							Cancel
						</button>
						<button
							type="submit"
							disabled={submitting}
							class="rounded-lg bg-store-accent px-5 py-2 text-sm font-medium text-white shadow-2xs transition hover:bg-store-accent-dark disabled:opacity-50"
						>
							{submitting ? 'Sending...' : 'Send Question'}
						</button>
					</div>
				</form>
			{/if}
		</div>
	</div>
{/if}
