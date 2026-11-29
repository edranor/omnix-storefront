<!-- Copyright (C) 2026 Robert Scott -->
<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
	let { data } = $props();
	const branding = $derived(data.storefront.branding);
	const contact = $derived(data.storefront.contactPage);
</script>

<svelte:head>
	<title>Privacy Policy — {branding.storeName}</title>
</svelte:head>

<div class="mx-auto max-w-4xl space-y-6">
	<div class="rounded-2xl border border-stone-200/90 bg-white p-6 shadow-2xs sm:p-8">
		<h1 class="text-xl font-medium text-stone-900 sm:text-2xl">
			Privacy Policy
		</h1>
		<p class="mt-2 text-xs text-stone-500">
			How {branding.storeName} collects, uses, and protects your personal information.
		</p>

		<div class="mt-6 space-y-6 border-t border-stone-100 pt-6 text-sm leading-relaxed text-stone-700">
			<section class="space-y-2">
				<h2 class="text-base font-semibold text-stone-900">1. Information We Collect</h2>
				<p>
					When you create a collector account, submit an item inquiry, or place an order with
					<strong>{branding.storeName}</strong>, we collect only the details needed to fulfill your
					request: your name, email address, optional telephone number, postal delivery address, and
					order or inquiry history.
				</p>
			</section>

			<section class="space-y-2">
				<h2 class="text-base font-semibold text-stone-900">2. How We Use Your Information</h2>
				<ul class="list-disc space-y-1 pl-5">
					<li>To verify your email address, secure your account, and manage your saved delivery addresses.</li>
					<li>To reserve specimens during checkout, process orders, issue commercial invoices, and dispatch parcels.</li>
					<li>To respond to item inquiries and send transactional emails (verification codes, order confirmations, invoices, and dispatch updates).</li>
				</ul>
			</section>

			<section class="space-y-2">
				<h2 class="text-base font-semibold text-stone-900">3. Payments &amp; Third-Party Processors</h2>
				<p>
					Online payments are processed directly by <strong>PayPal</strong>. We do not collect or store
					your payment card numbers or bank login credentials on this storefront. For approved
					<strong>Pay by Invoice</strong> orders, we retain only your invoice record and payment status.
				</p>
			</section>

			<section class="space-y-2">
				<h2 class="text-base font-semibold text-stone-900">4. Cookies &amp; Browser Storage</h2>
				<p>
					This storefront uses strictly necessary cookies and browser storage to operate — no
					third-party advertising or cross-site tracking cookies are used:
				</p>
				<ul class="list-disc space-y-1 pl-5">
					<li>
						<code class="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-xs text-stone-800">omnix_session</code>:
						an <code class="font-mono text-xs">HttpOnly</code> session cookie used solely to keep signed-in collectors authenticated.
					</li>
					<li>
						<strong>Browser storage</strong>: used locally to preserve your shopping basket and
						remember dismissed store announcement banners.
					</li>
				</ul>
			</section>

			<section class="space-y-2">
				<h2 class="text-base font-semibold text-stone-900">5. Data Retention &amp; Your Rights</h2>
				<p>
					Order and commercial invoice records are retained as required for accounting, tax, and
					provenance purposes. You can update your saved addresses and password at any time from your
					<a href="/account" class="font-semibold text-store-accent underline hover:text-store-accent-dark">Account</a>
					page.
				</p>
				<p>
					To request a copy, correction, or deletion of your personal data, please contact us
					{#if contact.publicEmail}
						at <a href="mailto:{contact.publicEmail}" class="font-semibold text-store-accent underline hover:text-store-accent-dark">{contact.publicEmail}</a>
					{:else}
						via our <a href="/contact" class="font-semibold text-store-accent underline hover:text-store-accent-dark">Contact page</a>
					{/if}
					{#if contact.locationSummary}
						({contact.locationSummary})
					{/if}.
				</p>
			</section>
		</div>
	</div>
</div>
