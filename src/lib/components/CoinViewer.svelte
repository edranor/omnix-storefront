<script lang="ts">
	import type { ListingImageRef } from '$lib/server/adapters/StoreAdapter';

	interface Props {
		images: ListingImageRef[];
		title: string;
	}

	let { images = [], title }: Props = $props();

	let activeIndex = $state(0);
	let zoomLevel = $state(1);
	let panX = $state(50);
	let panY = $state(50);

	const activeImage = $derived(images[activeIndex] || images[0] || null);

	function prevImage() {
		if (images.length <= 1) return;
		activeIndex = (activeIndex - 1 + images.length) % images.length;
		zoomLevel = 1;
	}

	function nextImage() {
		if (images.length <= 1) return;
		activeIndex = (activeIndex + 1) % images.length;
		zoomLevel = 1;
	}

	function toggleZoom() {
		if (zoomLevel === 1) {
			zoomLevel = 2.5;
		} else {
			zoomLevel = 1;
			panX = 50;
			panY = 50;
		}
	}

	function handlePointerMove(e: MouseEvent) {
		if (zoomLevel <= 1) return;
		const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
		if (rect.width > 0 && rect.height > 0) {
			panX = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
			panY = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
		}
	}

	function handleKeydown(e: KeyboardEvent) {
		if (images.length <= 1) return;
		if (e.key === 'ArrowLeft') {
			prevImage();
		} else if (e.key === 'ArrowRight') {
			nextImage();
		}
	}
</script>

<svelte:window onkeydown={handleKeydown} />

<div
	class="group relative flex flex-col overflow-hidden rounded-2xl border border-stone-200/90 bg-[#FAFAFA] p-3 shadow-xs"
	style="background-color: var(--store-card-bg, #FAFAFA);"
>
	<!-- Clean Pure White Specimen Stage -->
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="relative flex h-72 sm:h-80 w-full items-center justify-center overflow-hidden rounded-xl bg-white p-3 select-none {zoomLevel > 1 ? 'cursor-zoom-out' : 'cursor-zoom-in'}"
		onclick={toggleZoom}
		onmousemove={handlePointerMove}
	>
		{#if activeImage}
			<img
				src="/api/v1/images/{activeImage.hash}"
				alt="{title} - {activeImage.caption || `Image ${activeIndex + 1}`}"
				class="max-h-full max-w-full object-contain transition-transform duration-150"
				style="transform: scale({zoomLevel}); transform-origin: {panX}% {panY}%;"
			/>
		{:else}
			<div class="text-xs text-stone-400">No specimen image available</div>
		{/if}

		{#if images.length > 1 && zoomLevel === 1}
			<!-- Minimalist Semi-Transparent Navigation Chevrons -->
			<button
				type="button"
				onclick={(e) => {
					e.stopPropagation();
					prevImage();
				}}
				class="absolute left-2.5 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-full border border-stone-200 bg-white/90 text-stone-700 shadow-sm opacity-80 transition hover:bg-white hover:opacity-100 hover:text-[#1976D2]"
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
				class="absolute right-2.5 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-full border border-stone-200 bg-white/90 text-stone-700 shadow-sm opacity-80 transition hover:bg-white hover:opacity-100 hover:text-[#1976D2]"
				title="Next image (→)"
				aria-label="Next image"
			>
				<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
					<polyline points="9 18 15 12 9 6"></polyline>
				</svg>
			</button>

			<!-- Quiet Counter Pill in Bottom-Right Corner -->
			<span class="absolute bottom-2 right-2 rounded-md bg-stone-900/60 px-2 py-0.5 text-[10px] font-medium tracking-wide text-white backdrop-blur-xs">
				{activeIndex + 1} / {images.length}
			</span>
		{/if}
	</div>

	<!-- Minimal Dot Navigation (Only if multiple images) -->
	{#if images.length > 1}
		<div class="mt-2.5 flex items-center justify-center gap-1.5 pb-0.5">
			{#each images as _, idx}
				<button
					type="button"
					onclick={() => {
						activeIndex = idx;
						zoomLevel = 1;
					}}
					class="h-1.5 rounded-full transition-all {activeIndex === idx
						? 'w-5 bg-[#1976D2]'
						: 'w-1.5 bg-stone-300 hover:bg-stone-400'}"
					aria-label="Jump to image {idx + 1}"
				></button>
			{/each}
		</div>
	{/if}
</div>
