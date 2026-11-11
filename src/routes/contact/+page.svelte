<script lang="ts">
	import { renderMarkdown } from '$lib/utils/markdown';

	let { data } = $props();
	const contact = $derived(data.storefront.contactPage);
	const terms = $derived(data.storefront.termsPage);
	const branding = $derived(data.storefront.branding);

	let senderName = $state('');
	let senderEmail = $state('');
	let message = $state('');
	let termsAccepted = $state(false);
	let submitting = $state(false);
	let errorMsg = $state('');
	let submittedEventId = $state('');

	async function handleGeneralInquiry(e: SubmitEvent) {
		e.preventDefault();
		errorMsg = '';

		if (terms.requireTermsAcknowledgementOnInquiry && !termsAccepted) {
			errorMsg = "Please confirm that you have read and agree to the seller's Terms & Conditions.";
			return;
		}

		submitting = true;
		try {
			const res = await fetch('/api/inquiries', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					inventoryItemId: null,
					senderName,
					senderEmail,
					message,
					termsAccepted
				})
			});
			const result = await res.json();
			if (!res.ok) {
				errorMsg = result.message || 'Unable to submit inquiry.';
			} else {
				submittedEventId = result.eventId;
				senderName = '';
				senderEmail = '';
				message = '';
			}
		} catch {
			errorMsg = 'Network error while submitting inquiry.';
		} finally {
			submitting = false;
		}
	}
</script>

<svelte:head>
	<title>{contact.headline} — {branding.storeName}</title>
</svelte:head>

<div class="mx-auto grid max-w-5xl grid-cols-1 gap-8 lg:grid-cols-12">
	<!-- Seller Introduction -->
	<div class="rounded-2xl border border-store-chip-border/90 bg-store-card-bg p-6 shadow-2xs sm:p-8 lg:col-span-6">
		<h1 class="text-xl font-bold text-store-header-text sm:text-2xl">
			{contact.headline}
		</h1>

		<div class="mt-4">
			{@html renderMarkdown(contact.bodyMarkdown)}
		</div>

		<dl class="mt-6 space-y-3 border-t border-stone-200 pt-5 text-sm">
			<div>
				<dt class="text-xs font-medium text-stone-500">Location</dt>
				<dd class="font-normal text-stone-800">{contact.locationSummary}</dd>
			</div>
			{#if contact.publicEmail}
				<div>
					<dt class="text-xs font-medium text-stone-500">Direct Email</dt>
					<dd class="font-normal text-store-accent">
						<a href="mailto:{contact.publicEmail}" class="underline">{contact.publicEmail}</a>
					</dd>
				</div>
			{/if}
		</dl>
	</div>

	<!-- General Collector Contact / Want-List Inquiry Form -->
	{#if contact.enableGeneralInquiryForm}
		<div class="rounded-2xl border border-store-chip-border/90 bg-store-card-bg p-6 shadow-2xs sm:p-8 lg:col-span-6">
			<h2 class="text-base font-bold text-store-header-text">
				General Collector &amp; Want-List Enquiry
			</h2>
			<p class="mt-1 text-xs text-stone-600">
				Send a message with any questions or items on your want-list, and I will get back to you by email.
			</p>

			{#if !data.customer || !data.customer.emailVerified}
				<div class="mt-6 rounded-xl border border-store-chip-border bg-store-chip-bg/70 p-5 text-xs text-store-header-text">
					<div class="font-bold text-sm">Verified Collector Account Required</div>
					<p class="mt-1.5 leading-relaxed text-stone-600">
						To protect the store against automated spam, please sign in with your verified Collector Account before sending an enquiry or want-list message.
					</p>
					<a
						href="/login?redirect=/contact"
						class="mt-4 inline-block rounded-lg bg-store-accent px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-store-accent-dark"
					>
						Sign In / Create Collector Account →
					</a>
				</div>
			{:else if submittedEventId}
				<div class="mt-6 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900">
					<h3 class="font-medium">Want-List / Contact Message Sent</h3>
					<p class="mt-1 text-sm">
						Your message has been sent to the seller.
					</p>
					<button
						type="button"
						onclick={() => (submittedEventId = '')}
						class="mt-3 rounded-lg bg-emerald-800 px-4 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
					>
						Send Another Message
					</button>
				</div>
			{:else}
				<form onsubmit={handleGeneralInquiry} class="mt-5 space-y-4">
					{#if errorMsg}
						<div class="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
							{errorMsg}
						</div>
					{/if}

					<div class="rounded-lg border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-xs text-stone-700">
						Sending as verified collector: <strong>{data.customer.name}</strong> ({data.customer.email})
					</div>

					<div>
						<label for="contact-msg" class="block text-xs font-medium text-stone-600">
							Your Message or Want-List Details
						</label>
						<textarea
							id="contact-msg"
							rows="4"
							required
							bind:value={message}
							placeholder="Looking for a specific coin or stamp, want to arrange an alternative payment method, or have a question..."
							class="mt-1 w-full rounded-lg border border-stone-300 px-3.5 py-2 text-sm focus:border-store-accent focus:outline-none focus:ring-1 focus:ring-store-accent"
						></textarea>
					</div>

					{#if terms.requireTermsAcknowledgementOnInquiry}
						<label class="flex items-start gap-2.5 rounded-lg border border-stone-200 bg-stone-50 p-3 text-xs text-stone-700">
							<input
								type="checkbox"
								required
								bind:checked={termsAccepted}
								class="mt-0.5 h-4 w-4 rounded border-stone-300 text-store-accent focus:ring-store-accent"
							/>
							<span>
								I have read and agree to the seller's
								<a href="/terms" class="font-semibold text-stone-800 underline hover:text-stone-600">Terms &amp; Conditions</a>.
							</span>
						</label>
					{/if}

					<button
						type="submit"
						disabled={submitting}
						class="w-full rounded-xl bg-store-accent px-5 py-3 text-sm font-semibold text-white shadow-2xs transition hover:bg-store-accent-dark disabled:opacity-50"
					>
						{submitting ? 'Sending...' : 'Send Collector Enquiry'}
					</button>
				</form>
			{/if}
		</div>
	{/if}
</div>
