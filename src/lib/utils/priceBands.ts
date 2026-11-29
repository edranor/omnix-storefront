// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

export interface PriceBandConfig {
	label: string;
	min?: number | null;
	max?: number | null;
}

export interface PriceFacet {
	label: string;
	min: string;
	max: string;
	count: number;
}

export const PRESET_PRICE_TIERS: Record<string, { name: string; description: string; bands: PriceBandConfig[] }> = {
	BUDGET: {
		name: 'Budget / Low-Value',
		description: 'Ideal for entry-level and pocket-money collections (under £20)',
		bands: [
			{ label: 'Under £1', min: null, max: 1 },
			{ label: '£1 – £5', min: 1, max: 5 },
			{ label: '£5 – £20', min: 5, max: 20 },
			{ label: 'Over £20', min: 20, max: null }
		]
	},
	STANDARD: {
		name: 'Mid-Tier / General',
		description: 'Balanced for mixed general collections and commemorative issues',
		bands: [
			{ label: 'Under £10', min: null, max: 10 },
			{ label: '£10 – £25', min: 10, max: 25 },
			{ label: '£25 – £100', min: 25, max: 100 },
			{ label: 'Over £100', min: 100, max: null }
		]
	},
	PREMIUM: {
		name: 'Premium / High-Value',
		description: 'For rare sovereigns, gold, banknotes, and certified items',
		bands: [
			{ label: 'Under £50', min: null, max: 50 },
			{ label: '£50 – £250', min: 50, max: 250 },
			{ label: '£250 – £1,000', min: 250, max: 1000 },
			{ label: 'Over £1,000', min: 1000, max: null }
		]
	}
};

/**
 * Computes live price facets with counts for a given set of catalog items.
 * Uses explicitly configured bands if present, or dynamically adapts to the catalog's price range.
 */
export function computePriceFacets(
	items: { askingPrice: number }[],
	configuredBands?: PriceBandConfig[] | null,
	currencySymbol = '£'
): PriceFacet[] {
	let bands = configuredBands && configuredBands.length > 0 ? configuredBands : null;

	if (!bands) {
		// Adapt dynamically based on the highest price in the current catalog
		let maxPrice = 0;
		for (const item of items) {
			if (item.askingPrice > maxPrice) maxPrice = item.askingPrice;
		}

		if (maxPrice > 250) {
			bands = PRESET_PRICE_TIERS.PREMIUM.bands;
		} else if (maxPrice > 25) {
			bands = PRESET_PRICE_TIERS.STANDARD.bands;
		} else {
			bands = PRESET_PRICE_TIERS.BUDGET.bands;
		}
	}

	return bands.map((band) => {
		const minVal = band.min !== undefined && band.min !== null ? band.min : null;
		const maxVal = band.max !== undefined && band.max !== null ? band.max : null;

		let count = 0;
		for (const item of items) {
			const p = item.askingPrice;
			if (minVal !== null && maxVal !== null) {
				if (p >= minVal && p <= maxVal) count++;
			} else if (minVal !== null) {
				if (p > minVal) count++;
			} else if (maxVal !== null) {
				if (p <= maxVal) count++;
			}
		}

		// Ensure band label format
		let label = band.label;
		if (!label || label.trim() === '') {
			if (minVal !== null && maxVal !== null) {
				label = `${currencySymbol}${minVal} – ${currencySymbol}${maxVal}`;
			} else if (minVal !== null) {
				label = `Over ${currencySymbol}${minVal}`;
			} else if (maxVal !== null) {
				label = `Under ${currencySymbol}${maxVal}`;
			} else {
				label = 'All Prices';
			}
		}

		return {
			label,
			min: minVal !== null ? String(minVal) : '',
			max: maxVal !== null ? String(maxVal) : '',
			count
		};
	});
}
