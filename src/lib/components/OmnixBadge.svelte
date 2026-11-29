<!-- Copyright (C) 2026 Robert Scott -->
<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
	import OmnixLogo from './OmnixLogo.svelte';

	interface Props {
		variant?: 'header' | 'footer';
	}

	let { variant = 'footer' }: Props = $props();
</script>

{#if variant === 'header'}
	<span
		class="inline-flex items-center gap-1.5 rounded-full border border-store-chip-border bg-store-chip-bg px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-store-chip-text shadow-2xs select-none"
		data-omnix-cobranding="header"
		title="Omnix Storefront"
	>
		<OmnixLogo class="h-3.5 w-3.5 text-store-accent" />
		<span>Omnix Storefront</span>
	</span>
{:else}
	<div
		class="inline-flex items-center gap-2 rounded-lg border border-stone-200 bg-white px-3.5 py-1.5 text-xs font-medium text-stone-600 shadow-2xs transition hover:border-stone-300"
		data-omnix-cobranding="footer"
	>
		<OmnixLogo class="h-4 w-4 text-store-accent" />
		<span>Powered by <strong class="font-semibold text-stone-900">Omnix Storefront</strong></span>
	</div>
{/if}
