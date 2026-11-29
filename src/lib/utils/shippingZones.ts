// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { EUROPE_CODES } from '$lib/constants/countries';

export interface ShippingOptionLike {
	id: string;
	label: string;
	amount: number;
}

const UK_COUNTRY_CODES = new Set(['GB', 'UK', 'IM', 'JE', 'GG']);

/**
 * Filters configured shipping options to those applicable for a destination ISO country code.
 * Falls back to returning all options if no zone-specific options match.
 */
export function filterShippingOptionsForCountry<T extends ShippingOptionLike>(
	options: T[],
	countryCode: string
): T[] {
	if (options.length === 0) return [];
	const cc = (countryCode || '').trim().toUpperCase();
	const filtered = options.filter((opt) => {
		const idLow = opt.id.toLowerCase();
		const lblLow = opt.label.toLowerCase();
		if (UK_COUNTRY_CODES.has(cc)) {
			return (
				idLow.includes('uk') ||
				lblLow.includes('uk') ||
				(!idLow.includes('europe') && !idLow.includes('row'))
			);
		}
		if (EUROPE_CODES.has(cc)) {
			return idLow.includes('europe') || lblLow.includes('europe');
		}
		return idLow.includes('row') || lblLow.includes('world') || lblLow.includes('international');
	});
	return filtered.length > 0 ? filtered : options;
}
