<script lang="ts">
	interface Props {
		open: boolean;
		inventoryItemId: string;
		itemTitle: string;
		sku?: string;
		requireTermsAck: boolean;
		onClose: () => void;
	}

	let { open, inventoryItemId, itemTitle, sku, requireTermsAck, onClose }: Props = $props();

	let senderName = $state('');
	let senderEmail = $state('');
	let message = $state('');
	let termsAccepted = $state(false);
	let submitting = $state(false);
	let errorMsg = $state('');
	let submittedEventId = $state('');

	async function handleSubmit(e: SubmitEvent) {
		e.preventDefault();
		errorMsg = '';

		if (requireTermsAck && !termsAccepted) {
			errorMsg = "Please confirm that you have read and agree to the seller's Terms & Conditions.";
			return;
		}

		submitting = true;
		try {
			const res = await fetch('/api/inquiries', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					inventoryItemId,
					senderName,
					senderEmail,
					message,
					termsAccepted
				})
			});
			const data = await res.json();
			if (!res.ok) {
				errorMsg = data.message || 'Unable to send inquiry.';
			} else {
				submittedEventId = data.eventId;
			}
		} catch {
			errorMsg = 'Network error while submitting inquiry.';
		} finally {
			submitting = false;
		}
	}

	function resetAndClose() {
		submittedEventId = '';
		errorMsg = '';
		onClose();
	}
</script>

{#if open}
	<div
		class="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/70 p-4 backdrop-blur-xs"
		role="dialog"
		aria-modal="true"
		aria-labelledby="inquiry-modal-title"
	>
		<div class="w-full max-w-lg rounded-2xl border border-stone-200 bg-white p-6 shadow-2xl">
			<div class="flex items-start justify-between gap-4 border-b border-stone-200 pb-4">
				<div>
					<h2 id="inquiry-modal-title" class="text-base font-medium text-stone-900">
						Contact Seller
					</h2>
					<p class="mt-0.5 text-xs text-stone-500">
						{itemTitle}
						{#if sku}
							<span class="ml-1 font-mono font-semibold text-stone-700">({sku})</span>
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

			{#if submittedEventId}
				<div class="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900">
					<h3 class="font-medium">Message Sent</h3>
					<p class="mt-1 text-sm">
						Your message has been recorded in the Omnix Storefront 24/7 queue (Ref:
						<code class="font-mono text-xs">{submittedEventId}</code>). The seller will reply directly to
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
			{:else}
				<form onsubmit={handleSubmit} class="mt-4 space-y-4">
					{#if errorMsg}
						<div class="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
							{errorMsg}
						</div>
					{/if}

					<div>
						<label for="inq-name" class="block text-xs font-medium text-stone-700">
							Your Name
						</label>
						<input
							id="inq-name"
							type="text"
							required
							bind:value={senderName}
							placeholder="Arthur Pendelton"
							class="mt-1 w-full rounded-lg border border-stone-300 px-3.5 py-2 text-sm focus:border-[#1976D2] focus:outline-none focus:ring-1 focus:ring-[#1976D2]"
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
							placeholder="arthur@example.co.uk"
							class="mt-1 w-full rounded-lg border border-stone-300 px-3.5 py-2 text-sm focus:border-[#1976D2] focus:outline-none focus:ring-1 focus:ring-[#1976D2]"
						/>
					</div>

					<div>
						<label for="inq-message" class="block text-xs font-medium text-stone-700">
							Message / Offer / Question
						</label>
						<textarea
							id="inq-message"
							rows="4"
							required
							bind:value={message}
							placeholder={sku ? `I am interested in purchasing ${itemTitle} (${sku}). Can you provide further details or arrange payment?` : 'I am interested in purchasing this item. Can you provide further details or arrange a PayPal invoice / postal terms?'}
							class="mt-1 w-full rounded-lg border border-stone-300 px-3.5 py-2 text-sm focus:border-[#1976D2] focus:outline-none focus:ring-1 focus:ring-[#1976D2]"
						></textarea>
					</div>

					{#if requireTermsAck}
						<label class="flex items-start gap-2.5 rounded-lg border border-stone-200 bg-stone-50 p-3 text-xs text-stone-700">
							<input
								type="checkbox"
								required
								bind:checked={termsAccepted}
								class="mt-0.5 h-4 w-4 rounded border-stone-300 text-[#1976D2] focus:ring-[#1976D2]"
							/>
							<span>
								I have read and agree to the seller's
								<a href="/terms" target="_blank" class="font-medium text-stone-800 underline hover:text-stone-600">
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
							class="rounded-lg bg-[#1976D2] px-5 py-2 text-sm font-medium text-white shadow-2xs transition hover:bg-[#1565C0] disabled:opacity-50"
						>
							{submitting ? 'Sending...' : 'Send Message'}
						</button>
					</div>
				</form>
			{/if}
		</div>
	</div>
{/if}
