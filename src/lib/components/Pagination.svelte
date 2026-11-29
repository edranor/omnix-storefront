<!-- Copyright (C) 2026 Robert Scott -->
<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
	interface Props {
		currentPage: number;
		totalPages: number;
		totalFilteredCount: number;
		itemsPerPage: number;
		onPageChange: (page: number) => void;
		onPerPageChange: (perPage: number) => void;
	}

	let {
		currentPage,
		totalPages,
		totalFilteredCount,
		itemsPerPage,
		onPageChange,
		onPerPageChange
	}: Props = $props();

	function getVisiblePages(current: number, total: number): (number | '...')[] {
		if (total <= 7) {
			return Array.from({ length: total }, (_, i) => i + 1);
		}
		if (current <= 4) {
			return [1, 2, 3, 4, 5, '...', total];
		}
		if (current >= total - 3) {
			return [1, '...', total - 4, total - 3, total - 2, total - 1, total];
		}
		return [1, '...', current - 1, current, current + 1, '...', total];
	}
</script>

<div class="flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-stone-200/80 pt-4">
	<div class="flex items-center gap-2 text-xs text-stone-500">
		<span>
			Showing {((currentPage - 1) * itemsPerPage) + 1}–{Math.min(currentPage * itemsPerPage, totalFilteredCount)} of {totalFilteredCount} items
		</span>
		<span>•</span>
		<label class="flex items-center gap-1.5">
			<span>Per page:</span>
			<select
				value={itemsPerPage}
				onchange={(e) => onPerPageChange(Number((e.currentTarget as HTMLSelectElement).value))}
				class="rounded border border-stone-300 bg-white px-2 py-1 text-xs text-stone-700 shadow-2xs focus:border-store-accent focus:outline-hidden"
			>
				<option value={12}>12</option>
				<option value={24}>24</option>
				<option value={48}>48</option>
				<option value={96}>96</option>
			</select>
		</label>
	</div>

	<nav class="flex items-center gap-1" aria-label="Catalog Pagination">
		<button
			type="button"
			onclick={() => onPageChange(currentPage - 1)}
			disabled={currentPage === 1}
			class="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 shadow-2xs transition hover:bg-stone-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
			aria-label="Previous Page"
		>
			‹ Prev
		</button>

		{#each getVisiblePages(currentPage, totalPages) as p}
			{#if p === '...'}
				<span class="px-2 text-xs text-stone-400">…</span>
			{:else}
				<button
					type="button"
					onclick={() => onPageChange(Number(p))}
					class="min-w-[32px] rounded-lg border px-2.5 py-1 text-xs font-semibold transition cursor-pointer {currentPage === p
						? 'border-store-accent bg-store-accent text-white shadow-2xs'
						: 'border-stone-300 bg-white text-stone-700 hover:bg-stone-50'}"
				>
					{p}
				</button>
			{/if}
		{/each}

		<button
			type="button"
			onclick={() => onPageChange(currentPage + 1)}
			disabled={currentPage === totalPages}
			class="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 shadow-2xs transition hover:bg-stone-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
			aria-label="Next Page"
		>
			Next ›
		</button>
	</nav>
</div>
