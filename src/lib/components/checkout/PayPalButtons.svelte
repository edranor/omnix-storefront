<!-- Copyright (C) 2026 Robert Scott -->
<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
	import { buildPayPalSdkUrl } from '$lib/utils/checkoutState';

	interface CompletedOrderPayload {
		id: string;
		orderNumber: string;
		status: string;
		paymentMethod: string;
		totalAmount: number;
		currency: string;
	}

	let {
		orderId,
		clientId,
		currency = 'GBP',
		onSuccess,
		onError,
		onSubmittingChange
	}: {
		orderId: string;
		clientId: string;
		currency?: string;
		onSuccess: (order: CompletedOrderPayload) => void | Promise<void>;
		onError: (message: string) => void;
		onSubmittingChange: (submitting: boolean) => void;
	} = $props();

	let container = $state<HTMLDivElement | null>(null);
	let sdkLoaded = $state(false);
	let hasError = $state(false);
	let retryCount = $state(0);
	let lastRenderedKey: string | null = null;

	function getPageCspNonce(): string {
		if (typeof document === 'undefined') return '';
		const el = document.querySelector<HTMLScriptElement>('script[nonce]');
		return el?.nonce || el?.getAttribute('nonce') || '';
	}

	async function loadPayPalSdk(cid: string, curr: string) {
		if (typeof window === 'undefined') return;
		if ((window as any).paypal) {
			sdkLoaded = true;
			return;
		}
		const existingScript = document.getElementById('paypal-sdk-script') as HTMLScriptElement | null;
		if (existingScript) {
			return new Promise<void>((resolve, reject) => {
				if ((window as any).paypal) {
					sdkLoaded = true;
					resolve();
					return;
				}
				existingScript.addEventListener(
					'load',
					() => {
						sdkLoaded = true;
						resolve();
					},
					{ once: true }
				);
				existingScript.addEventListener(
					'error',
					() => reject(new Error('Failed to load PayPal SDK')),
					{ once: true }
				);
			});
		}

		return new Promise<void>((resolve, reject) => {
			const script = document.createElement('script');
			script.id = 'paypal-sdk-script';
			script.src = buildPayPalSdkUrl(cid, curr);
			script.async = true;
			const pageNonce = getPageCspNonce();
			if (pageNonce) {
				script.nonce = pageNonce;
				script.setAttribute('data-csp-nonce', pageNonce);
			}
			script.onload = () => {
				sdkLoaded = true;
				resolve();
			};
			script.onerror = () => {
				script.remove();
				reject(new Error('Failed to load PayPal SDK'));
			};
			document.head.appendChild(script);
		});
	}

	function retryPayPal() {
		lastRenderedKey = null;
		hasError = false;
		sdkLoaded = false;
		onError('');
		retryCount += 1;
	}

	$effect(() => {
		const targetKey = `${orderId}:${clientId}:${currency}:${retryCount}`;
		if (!orderId || !clientId || !container || lastRenderedKey === targetKey) {
			return;
		}

		let cancelled = false;
		lastRenderedKey = targetKey;
		hasError = false;

		loadPayPalSdk(clientId, currency)
			.then(() => {
				if (cancelled) return;
				const paypal = (window as any).paypal;
				if (!paypal?.Buttons || !container) {
					hasError = true;
					onError('PayPal buttons are temporarily unavailable. Please try again.');
					return;
				}
				container.innerHTML = '';
				return paypal
					.Buttons({
						createOrder: async () => {
							onError('');
							const res = await fetch('/api/checkout/paypal/create', {
								method: 'POST',
								headers: { 'Content-Type': 'application/json' },
								body: JSON.stringify({ orderId })
							});
							const data = await res.json();
							if (!res.ok) {
								throw new Error(data.message || 'Failed to create PayPal order');
							}
							return data.paypalOrderId;
						},
						onApprove: async (data: any) => {
							onSubmittingChange(true);
							onError('');
							try {
								const res = await fetch('/api/checkout/confirm', {
									method: 'POST',
									headers: { 'Content-Type': 'application/json' },
									body: JSON.stringify({
										orderId,
										paypalOrderId: data.orderID
									})
								});
								const result = await res.json();
								if (!res.ok) {
									hasError = true;
									onError(result.message || 'Payment capture failed.');
								} else {
									await onSuccess(result.order);
								}
							} catch (err: any) {
								hasError = true;
								onError(err?.message || 'Failed to complete payment.');
							} finally {
								onSubmittingChange(false);
							}
						},
						onError: (err: any) => {
							console.error('[PayPal SDK Error]', err);
							hasError = true;
							onError('PayPal experienced an error. Please try again.');
						}
					})
					.render(container)
					.catch((err: any) => {
						console.error('[PayPal Render Error]', err);
						if (!cancelled) {
							hasError = true;
							onError('Could not render PayPal payment buttons. Please try again.');
						}
					});
			})
			.catch((err) => {
				if (cancelled) return;
				console.error('[PayPal Load Error]', err);
				hasError = true;
				onError('Could not load PayPal buttons. Please reload or check your connection.');
			});

		return () => {
			cancelled = true;
		};
	});
</script>

<div class="mt-6">
	<div bind:this={container} class="min-h-[150px]"></div>
	{#if !sdkLoaded && !hasError}
		<div class="py-4 text-center text-xs text-stone-500 animate-pulse">
			Loading secure PayPal buttons...
		</div>
	{:else if hasError}
		<div class="mt-3 text-center">
			<button
				type="button"
				onclick={retryPayPal}
				class="rounded-lg border border-stone-300 bg-white px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50 cursor-pointer"
			>
				Retry Loading PayPal
			</button>
		</div>
	{/if}
</div>
