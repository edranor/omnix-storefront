// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { writable } from 'svelte/store';
import { formatNumismaticTitle } from '$lib/utils/numismatics';

export interface BundleSelectionItem {
	inventoryItemId: string;
	listingId: string;
	slug?: string;
	sku?: string;
	title: string;
	askingPrice: number;
	currency: string;
	imageHash?: string;
}

const STORAGE_KEY = 'omnix_bundle_items_v1';

function loadInitialBundle(): BundleSelectionItem[] {
	if (typeof window === 'undefined') return [];
	try {
		const raw = window.localStorage.getItem(STORAGE_KEY);
		if (!raw) return [];
		const parsed = JSON.parse(raw);
		if (Array.isArray(parsed)) {
			return parsed
				.filter(
					(i) => i && typeof i.inventoryItemId === 'string' && typeof i.askingPrice === 'number'
				)
				.map((i) => ({
					...i,
					title: formatNumismaticTitle(i.title) || i.title
				}));
		}
	} catch {
		// ignore localStorage read errors
	}
	return [];
}

function createBundleStore() {
	const store = writable<BundleSelectionItem[]>(loadInitialBundle());

	store.subscribe((items) => {
		if (typeof window === 'undefined') return;
		try {
			window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
		} catch {
			// ignore localStorage write errors
		}
	});

	return {
		subscribe: store.subscribe,
		add(item: BundleSelectionItem) {
			const formatted = {
				...item,
				title: formatNumismaticTitle(item.title) || item.title
			};
			store.update((current) => {
				if (current.some((c) => c.inventoryItemId === formatted.inventoryItemId)) {
					return current;
				}
				return [...current, formatted];
			});
		},
		remove(inventoryItemId: string) {
			store.update((current) => current.filter((c) => c.inventoryItemId !== inventoryItemId));
		},
		toggle(item: BundleSelectionItem) {
			const formatted = {
				...item,
				title: formatNumismaticTitle(item.title) || item.title
			};
			store.update((current) => {
				if (current.some((c) => c.inventoryItemId === formatted.inventoryItemId)) {
					return current.filter((c) => c.inventoryItemId !== formatted.inventoryItemId);
				}
				return [...current, formatted];
			});
		},
		clear() {
			store.set([]);
		}
	};
}

export const bundleStore = createBundleStore();
export const bundleCheckoutModalOpen = writable<boolean>(false);
