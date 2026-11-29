<!-- Copyright (C) 2026 Robert Scott -->
<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<script lang="ts">
	import type { ListingItemDetails } from '$lib/server/adapters/StoreAdapter';
	import { formatNumismaticTitle, getDisplayFaceValue } from '$lib/utils/numismatics';

	interface Props {
		open: boolean;
		item: ListingItemDetails | null;
		askingPrice?: number;
		currency?: string;
		status?: string;
		slug?: string;
		onClose: () => void;
	}

	let { open, item, askingPrice, currency = 'GBP', status = 'ACTIVE', slug, onClose }: Props = $props();

	let activeIndex = $state(0);
	let zoomLevel = $state(1);
	let panX = $state(50);
	let panY = $state(50);

	$effect(() => {
		if (open) {
			activeIndex = 0;
			zoomLevel = 1;
			panX = 50;
			panY = 50;
		}
	});

	const images = $derived(item?.imageHashes || []);
	const activeImage = $derived(images[activeIndex] || images[0] || null);

	const derivedTitle = $derived.by(() => {
		if (!item) return '';
		const parts = [
			item.countryName || item.countryCode,
			item.issueYear ? String(item.issueYear) : null,
			getDisplayFaceValue(item)
		].filter(Boolean);
		return parts.length > 0 ? parts.join(' ') : formatNumismaticTitle(item.title, item.countryName);
	});

	const isAlreadyOnListingPage = $derived(
		typeof window !== 'undefined' && window.location.pathname.startsWith('/item/')
	);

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

	function handlePointerMove(e: MouseEvent | PointerEvent | TouchEvent) {
		if (zoomLevel <= 1) return;
		const target = e.currentTarget as HTMLElement;
		const rect = target.getBoundingClientRect();
		if (rect.width > 0 && rect.height > 0) {
			let clientX = 0;
			let clientY = 0;
			if ('touches' in e && e.touches.length > 0) {
				clientX = e.touches[0].clientX;
				clientY = e.touches[0].clientY;
			} else if ('clientX' in e) {
				clientX = (e as MouseEvent).clientX;
				clientY = (e as MouseEvent).clientY;
			}
			panX = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
			panY = Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100));
		}
	}

	function handleKeydown(e: KeyboardEvent) {
		if (!open) return;
		if (e.key === 'Escape') {
			onClose();
		} else if (e.key === 'ArrowLeft') {
			prevImage();
		} else if (e.key === 'ArrowRight') {
			nextImage();
		}
	}

	function formatPrice(amount?: number, curr?: string): string {
		if (amount === undefined || amount === null) return '';
		const symbols: Record<string, string> = { GBP: '£', USD: '$', EUR: '€' };
		const sym = symbols[curr || 'GBP'] || `${curr || 'GBP'} `;
		return `${sym}${amount.toFixed(2)}`;
	}
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open && item}
	<!-- Modal Backdrop -->
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<div
		class="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-xs p-3 sm:p-6 animate-fade-in outline-hidden"
		role="dialog"
		tabindex="-1"
		aria-modal="true"
		aria-label="Image inspection lightbox"
		onclick={(e) => {
			if (e.target === e.currentTarget) onClose();
		}}
	>
		<!-- svelte-ignore a11y_click_events_have_key_events -->
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<!-- Modal Container -->
		<div
			class="relative flex flex-col h-[90vh] w-[95vw] max-w-5xl overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-2xl"
			onclick={(e) => e.stopPropagation()}
		>
			<!-- Top Header -->
			<div class="flex items-center justify-between border-b border-stone-200 bg-stone-50/90 px-4 py-2.5">
				<div class="flex items-center gap-2">
					<span class="text-xs font-semibold text-stone-700 truncate max-w-md sm:max-w-xl">
						{derivedTitle}
					</span>
				</div>

				<div class="flex items-center gap-3">
					<span class="text-[11px] text-stone-400 hidden sm:inline">
						{zoomLevel > 1 ? 'Click to reset' : 'Click to zoom (2.5x)'} • Esc to close
					</span>
					<button
						type="button"
						onclick={onClose}
						class="flex h-7 w-7 items-center justify-center rounded-lg text-stone-400 transition hover:bg-stone-200 hover:text-stone-700"
						aria-label="Close image lightbox"
					>
						<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
							<line x1="18" y1="6" x2="6" y2="18"></line>
							<line x1="6" y1="6" x2="18" y2="18"></line>
						</svg>
					</button>
				</div>
			</div>

			<!-- Main Pure White Specimen Inspection Stage -->
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="relative flex flex-1 min-h-0 w-full items-center justify-center overflow-hidden bg-white p-4 sm:p-6 select-none {zoomLevel > 1 ? 'cursor-zoom-out' : 'cursor-zoom-in'}"
				onclick={toggleZoom}
				onmousemove={handlePointerMove}
				ontouchmove={handlePointerMove}
			>
				{#if activeImage}
					<img
						src="/api/v1/images/{activeImage.hash}"
						alt="{derivedTitle} - Photo"
						class="h-full w-full object-contain transition-transform duration-150"
						style="transform: scale({zoomLevel}); transform-origin: {panX}% {panY}%;"
					/>
				{:else}
					<div class="text-sm text-stone-400">No image available</div>
				{/if}

				<!-- Chevrons for multiple photos -->
				{#if images.length > 1 && zoomLevel === 1}
					<button
						type="button"
						onclick={(e) => {
							e.stopPropagation();
							prevImage();
						}}
						class="absolute left-3 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-full border border-stone-200 bg-white/90 text-stone-700 shadow-md opacity-90 transition hover:bg-white hover:opacity-100 hover:text-store-accent"
						title="Previous photo (←)"
						aria-label="Previous photo"
					>
						<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
							<polyline points="15 18 9 12 15 6"></polyline>
						</svg>
					</button>

					<button
						type="button"
						onclick={(e) => {
							e.stopPropagation();
							nextImage();
						}}
						class="absolute right-3 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-full border border-stone-200 bg-white/90 text-stone-700 shadow-md opacity-90 transition hover:bg-white hover:opacity-100 hover:text-store-accent"
						title="Next photo (→)"
						aria-label="Next photo"
					>
						<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
							<polyline points="9 18 15 12 9 6"></polyline>
						</svg>
					</button>

					<span class="absolute bottom-3 right-3 rounded-md bg-stone-900/70 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur-xs">
						{activeIndex + 1} / {images.length}
					</span>
				{/if}
			</div>

			<!-- Dot Navigation for Multiple Photos -->
			{#if images.length > 1}
				<div class="flex items-center justify-center gap-1.5 border-t border-stone-100 bg-stone-50/50 py-2">
					{#each images as _, idx}
						<button
							type="button"
							onclick={() => {
								activeIndex = idx;
								zoomLevel = 1;
							}}
							class="h-2 rounded-full transition-all {activeIndex === idx
								? 'w-6 bg-store-accent'
								: 'w-2 bg-stone-300 hover:bg-stone-400'}"
							aria-label="Jump to photo {idx + 1}"
						></button>
					{/each}
				</div>
			{/if}

			<!-- Bottom Details & Direct Purchase CTA Strip -->
			<div class="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 bg-stone-50 px-5 py-3.5">
				<div>
					<div class="flex flex-wrap items-center gap-2">
						<span class="text-base font-bold text-stone-900 {status === 'SOLD' ? 'line-through opacity-60' : ''}">
							{formatPrice(askingPrice, currency)}
						</span>
						{#if item.certification?.service && item.certification.service !== 'RAW'}
							<span class="rounded bg-stone-900 px-2 py-0.5 text-xs font-semibold text-white">
								{item.certification.service} {item.certification.grade}
							</span>
						{:else if item.conditionName || item.conditionCode}
							<span class="rounded border border-stone-200 bg-white px-2 py-0.5 text-xs font-medium text-stone-700">
								Grade: {item.conditionName || item.conditionCode}
							</span>
						{/if}
						{#if status === 'SOLD'}
							<span class="rounded bg-red-600 px-2 py-0.5 text-xs font-bold text-white uppercase">
								SOLD
							</span>
						{:else if status === 'RESERVED'}
							<span class="rounded border border-amber-300 bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900 uppercase">
								ON HOLD
							</span>
						{/if}
					</div>
					<div class="mt-0.5 text-xs text-stone-500">
						<span>{item.countryName || item.countryCode}</span>
						{#if item.issueYear}
							<span>• {item.issueYear}</span>
						{/if}
						{#if item.faceValue || item.faceValueInscription}
							<span>• {getDisplayFaceValue(item)}</span>
						{/if}
					</div>
				</div>

				{#if !isAlreadyOnListingPage}
					<div class="flex items-center gap-2">
						<a
							href="/item/{slug || ''}"
							class="inline-flex items-center gap-1.5 rounded-xl bg-store-accent px-4 py-2 text-xs font-bold text-white shadow-2xs transition hover:bg-store-accent-dark"
						>
							<span>View Full Listing &amp; Details</span>
							<span>→</span>
						</a>
					</div>
				{/if}
			</div>
		</div>
	</div>
{/if}
