// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { DEFAULT_SHIPPING_RATE_OPTIONS } from '$lib/server/plugins/types';
import { filterShippingOptionsForCountry } from './shippingZones';

describe('filterShippingOptionsForCountry', () => {
	it('returns UK options for GB, UK, and Crown Dependencies (IM, JE, GG)', () => {
		for (const code of ['GB', 'uk', 'IM', 'JE', 'GG']) {
			const res = filterShippingOptionsForCountry(DEFAULT_SHIPPING_RATE_OPTIONS, code);
			expect(res.map((o) => o.id)).toEqual(['uk_1st', 'uk_signed']);
		}
	});

	it('returns Europe options for European country codes', () => {
		const fr = filterShippingOptionsForCountry(DEFAULT_SHIPPING_RATE_OPTIONS, 'FR');
		expect(fr.map((o) => o.id)).toEqual(['europe']);
	});

	it('returns Rest of World options for non-UK, non-Europe countries', () => {
		const us = filterShippingOptionsForCountry(DEFAULT_SHIPPING_RATE_OPTIONS, 'US');
		expect(us.map((o) => o.id)).toEqual(['row']);
	});

	it('falls back to all options if no zone-specific match exists', () => {
		const custom = [{ id: 'flat', label: 'Flat Courier', amount: 5.0 }];
		expect(filterShippingOptionsForCountry(custom, 'US')).toEqual(custom);
		expect(filterShippingOptionsForCountry([], 'GB')).toEqual([]);
	});
});
