<!-- Copyright (C) 2026 Robert Scott -->
<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';

	interface Props {
		onOpenAdvanced?: () => void;
	}

	let { onOpenAdvanced }: Props = $props();

	const currentQuery = $derived(page.url.searchParams.get('q') || '');
	let inputQuery = $state('');

	$effect(() => {
		inputQuery = currentQuery;
	});

	function updateUrl(newQ: string) {
		const params = new URLSearchParams(page.url.search);

		if (newQ.trim()) {
			params.set('q', newQ.trim());
		} else {
			params.delete('q');
		}
		params.delete('page');

		const queryString = params.toString();
		const target = queryString ? `/?${queryString}` : '/';
		goto(target, { reset: page.url.pathname !== '/' });
	}

	function handleSubmit(e?: SubmitEvent) {
		if (e) e.preventDefault();
		updateUrl(inputQuery);
	}

	function handleClearQuery() {
		inputQuery = '';
		updateUrl('');
	}
</script>

<form
	onsubmit={handleSubmit}
	class="flex w-full max-w-2xl items-center rounded-lg border border-store-chip-border bg-white shadow-2xs transition focus-within:border-store-accent focus-within:ring-2 focus-within:ring-store-accent/20"
	role="search"
>
	<!-- Search Keyword Input -->
	<div class="relative flex flex-1 items-center min-w-0">
		<div class="pointer-events-none pl-3 text-stone-400">
			<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
				<circle cx="11" cy="11" r="8"></circle>
				<line x1="21" y1="21" x2="16.65" y2="16.65"></line>
			</svg>
		</div>
		<input
			type="search"
			bind:value={inputQuery}
			placeholder="Search title, year, Spink#, KM#, Pick#..."
			class="h-9 w-full bg-transparent px-2.5 text-xs text-stone-900 placeholder:text-stone-400 focus:outline-hidden"
			aria-label="Search catalog items"
		/>
		{#if inputQuery.trim().length > 0}
			<button
				type="button"
				onclick={handleClearQuery}
				class="mr-2 rounded-full p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
				title="Clear search"
				aria-label="Clear search"
			>
				<svg class="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
					<line x1="18" y1="6" x2="6" y2="18"></line>
					<line x1="6" y1="6" x2="18" y2="18"></line>
				</svg>
			</button>
		{/if}
	</div>

	<!-- Submit Search Button -->
	<button
		type="submit"
		class="flex h-9 shrink-0 items-center justify-center bg-store-accent px-4 text-xs font-semibold text-white transition hover:bg-store-accent-dark {onOpenAdvanced ? '' : 'rounded-r-lg'}"
		title="Search"
		aria-label="Submit search"
	>
		<span>Search</span>
	</button>

	<!-- Advanced Filters Modal Trigger -->
	{#if onOpenAdvanced}
		<button
			type="button"
			onclick={onOpenAdvanced}
			class="flex h-9 shrink-0 items-center justify-center rounded-r-lg border-l border-stone-200 bg-stone-50 px-2.5 text-xs font-medium text-stone-600 transition hover:bg-stone-100 hover:text-stone-900"
			title="Advanced Catalog Filters (Set, Theme, Price)"
			aria-label="Open advanced catalog filters"
		>
			<svg class="h-3.5 w-3.5 text-stone-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
				<line x1="4" y1="21" x2="4" y2="14"></line>
				<line x1="4" y1="10" x2="4" y2="3"></line>
				<line x1="12" y1="21" x2="12" y2="12"></line>
				<line x1="12" y1="8" x2="12" y2="3"></line>
				<line x1="20" y1="21" x2="20" y2="16"></line>
				<line x1="20" y1="12" x2="20" y2="3"></line>
				<line x1="1" y1="14" x2="7" y2="14"></line>
				<line x1="9" y1="8" x2="15" y2="8"></line>
				<line x1="17" y1="16" x2="23" y2="16"></line>
			</svg>
		</button>
	{/if}
</form>
