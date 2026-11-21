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
	let rendering = $state(false);
	let hasError = $state(false);

	async function loadPayPalSdk(cid: string, curr: string) {
		if (typeof window === 'undefined') return;
		if ((window as any).paypal) {
			sdkLoaded = true;
			return;
		}
		const existingScript = document.getElementById('paypal-sdk-script');
		if (existingScript) {
			sdkLoaded = true;
			return;
		}

		return new Promise<void>((resolve, reject) => {
			const script = document.createElement('script');
			script.id = 'paypal-sdk-script';
			script.src = buildPayPalSdkUrl(cid, curr);
			script.async = true;
			script.onload = () => {
				sdkLoaded = true;
				resolve();
			};
			script.onerror = () => reject(new Error('Failed to load PayPal SDK'));
			document.head.appendChild(script);
		});
	}

	$effect(() => {
		if (orderId && clientId && container && !rendering) {
			rendering = true;
			loadPayPalSdk(clientId, currency)
				.then(() => {
					const paypal = (window as any).paypal;
					if (!paypal?.Buttons || !container) return;
					container.innerHTML = '';
					paypal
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
							rendering = false;
						});
				})
				.catch((err) => {
					console.error('[PayPal Load Error]', err);
					hasError = true;
					onError('Could not load PayPal buttons. Please reload or check your connection.');
					rendering = false;
				});
		}
	});
</script>

<div class="mt-6">
	<div bind:this={container} class="min-h-[150px]"></div>
	{#if !sdkLoaded && !hasError}
		<div class="py-4 text-center text-xs text-stone-500 animate-pulse">
			Loading secure PayPal buttons...
		</div>
	{/if}
</div>
