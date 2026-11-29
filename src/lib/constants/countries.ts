// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

export interface CountryOption {
	code: string;
	name: string;
}

export const COUNTRIES: CountryOption[] = [
	{ code: 'GB', name: 'United Kingdom' },
	{ code: 'IE', name: 'Ireland' },
	{ code: 'FR', name: 'France' },
	{ code: 'DE', name: 'Germany' },
	{ code: 'BE', name: 'Belgium' },
	{ code: 'NL', name: 'Netherlands' },
	{ code: 'ES', name: 'Spain' },
	{ code: 'IT', name: 'Italy' },
	{ code: 'PT', name: 'Portugal' },
	{ code: 'AT', name: 'Austria' },
	{ code: 'CH', name: 'Switzerland' },
	{ code: 'SE', name: 'Sweden' },
	{ code: 'DK', name: 'Denmark' },
	{ code: 'NO', name: 'Norway' },
	{ code: 'PL', name: 'Poland' },
	{ code: 'US', name: 'United States' },
	{ code: 'CA', name: 'Canada' },
	{ code: 'AU', name: 'Australia' },
	{ code: 'NZ', name: 'New Zealand' },
	{ code: 'JP', name: 'Japan' }
];

export const EUROPE_CODES = new Set([
	'IE', 'FR', 'DE', 'BE', 'NL', 'ES', 'IT', 'PT', 'AT', 'CH', 'SE', 'DK', 'NO', 'FI', 'PL', 'CZ', 'GR'
]);
