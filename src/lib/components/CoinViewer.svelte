<!-- Copyright (C) 2026 Robert Scott -->
<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
	import type { ListingImageRef } from '$lib/server/adapters/StoreAdapter';

	interface Props {
		images: ListingImageRef[];
		title: string;
		onImageClick?: (index: number) => void;
	}

	let { images = [], title, onImageClick }: Props = $props();

	let activeIndex = $state(0);

	const activeImage = $derived(images[activeIndex] || images[0] || null);

	function prevImage() {
		if (images.length <= 1) return;
		activeIndex = (activeIndex - 1 + images.length) % images.length;
	}

	function nextImage() {
		if (images.length <= 1) return;
		activeIndex = (activeIndex + 1) % images.length;
	}

	function handleClick() {
		if (onImageClick) {
			onImageClick(activeIndex);
		}
	}

	function handleKeydown(e: KeyboardEvent) {
		if (images.length <= 1) return;
		// Do not intercept if focus is inside an input, textarea, or select
		const activeEl = document.activeElement;
		const isFormElement =
			activeEl instanceof HTMLInputElement ||
			activeEl instanceof HTMLTextAreaElement ||
			activeEl instanceof HTMLSelectElement ||
			(activeEl as HTMLElement)?.isContentEditable;
		if (isFormElement) return;

		// Do not intercept if a modal (dialog) is currently open on top
		if (document.querySelector('[role="dialog"]')) return;

		if (e.key === 'ArrowLeft') {
			prevImage();
		} else if (e.key === 'ArrowRight') {
			nextImage();
		}
	}
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="group relative flex flex-col overflow-hidden rounded-2xl border border-stone-200/90 bg-store-card-bg p-2.5 shadow-xs">
	<!-- Clean Pure White Specimen Stage with Click to Enlarge / Lightbox Trigger -->
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="relative flex h-56 sm:h-64 lg:h-72 w-full items-center justify-center overflow-hidden rounded-xl bg-white p-2.5 select-none cursor-pointer group/stage"
		onclick={handleClick}
	>
		{#if activeImage}
			<img
				src="/api/v1/images/{activeImage.hash}"
				alt="{title} - {activeImage.caption || `Image ${activeIndex + 1}`}"
				class="h-full w-full object-contain transition-transform duration-200 group-hover/stage:scale-105"
			/>
		{:else}
			<div class="text-xs text-stone-400">No image available</div>
		{/if}

		{#if images.length > 1}
			<!-- Minimalist Navigation Chevrons -->
			<button
				type="button"
				onclick={(e) => {
					e.stopPropagation();
					prevImage();
				}}
				class="absolute left-2.5 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-full border border-stone-200 bg-white/90 text-stone-700 shadow-sm opacity-80 transition hover:bg-white hover:opacity-100 hover:text-store-accent"
				title="Previous image (←)"
				aria-label="Previous image"
			>
				<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
					<polyline points="15 18 9 12 15 6"></polyline>
				</svg>
			</button>
			<button
				type="button"
				onclick={(e) => {
					e.stopPropagation();
					nextImage();
				}}
				class="absolute right-2.5 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-full border border-stone-200 bg-white/90 text-stone-700 shadow-sm opacity-80 transition hover:bg-white hover:opacity-100 hover:text-store-accent"
				title="Next image (→)"
				aria-label="Next image"
			>
				<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
					<polyline points="9 18 15 12 9 6"></polyline>
				</svg>
			</button>

			<!-- Quiet Counter Pill in Bottom-Right Corner -->
			<span class="absolute top-2 right-2 rounded-md bg-stone-900/60 px-2 py-0.5 text-[10px] font-medium tracking-wide text-white backdrop-blur-xs">
				{activeIndex + 1} / {images.length}
			</span>
		{/if}
	</div>

	<!-- Minimal Dot Navigation (Only if multiple images) -->
	{#if images.length > 1}
		<div class="mt-2 flex items-center justify-center gap-1.5 pb-0.5">
			{#each images as _, idx}
				<button
					type="button"
					onclick={() => {
						activeIndex = idx;
					}}
					class="h-1.5 rounded-full transition-all {activeIndex === idx
						? 'w-5 bg-store-accent'
						: 'w-1.5 bg-stone-300 hover:bg-stone-400'}"
					aria-label="Jump to image {idx + 1}"
				></button>
			{/each}
		</div>
	{/if}

	<!-- Clear Persistent Caption Below Image Container -->
	{#if activeImage}
		<div class="mt-1.5 flex items-center justify-center">
			<button
				type="button"
				onclick={handleClick}
				class="inline-flex items-center gap-1.5 text-xs font-medium text-stone-500 hover:text-store-accent transition"
			>
				<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
					<circle cx="11" cy="11" r="8"></circle>
					<line x1="21" y1="21" x2="16.65" y2="16.65"></line>
					<line x1="11" y1="8" x2="11" y2="14"></line>
					<line x1="8" y1="11" x2="14" y2="11"></line>
				</svg>
				<span>Click to see full view</span>
			</button>
		</div>
	{/if}
</div>
