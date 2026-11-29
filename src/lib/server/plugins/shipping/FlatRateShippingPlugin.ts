// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	DEFAULT_SHIPPING_RATES,
	DEFAULT_SHIPPING_RATE_OPTIONS,
	type ConfigFieldSchema,
	type ShippingOptionResult,
	type ShippingPlugin,
	type ShippingRateConfig,
	type ShippingRateContext,
	type ShippingRateOption
} from '../types';

const UK_COUNTRY_CODES = new Set(['GB', 'UK', 'IM', 'JE', 'GG']);
const EUROPE_COUNTRY_CODES = new Set([
	'AL', 'AD', 'AM', 'AT', 'AZ', 'BA', 'BE', 'BG', 'BY', 'CH', 'CY', 'CZ', 'DE', 'DK',
	'EE', 'ES', 'FI', 'FO', 'FR', 'GE', 'GI', 'GL', 'GR', 'HR', 'HU', 'IE', 'IS', 'IT',
	'LI', 'LT', 'LU', 'LV', 'MC', 'MD', 'ME', 'MK', 'MT', 'NL', 'NO', 'PL', 'PT', 'RO',
	'RS', 'SE', 'SI', 'SK', 'SM', 'TR', 'UA', 'VA', 'XK'
]);

/**
 * Canonical reference implementation of a ShippingPlugin.
 * Stores and reads its rate table from the unified `plugin_config` table
 * (`plugin_id = 'shipping:flat-rate'`).
 */
export class FlatRateShippingPlugin implements ShippingPlugin<ShippingRateConfig> {
	readonly id = 'shipping:flat-rate';
	readonly type = 'SHIPPING' as const;
	readonly name = 'Flat Rate Shipping';
	readonly description =
		'Configurable flat-rate postage tiers (UK, Europe, Rest of World) with minimum basket value enforcement.';

	getDefaultConfig(): ShippingRateConfig {
		return {
			...DEFAULT_SHIPPING_RATES,
			options: [...DEFAULT_SHIPPING_RATE_OPTIONS]
		};
	}

	getConfigSchema(): ConfigFieldSchema[] {
		return [
			{
				key: 'minimumBundleValue',
				label: 'Minimum Basket Order Value (£)',
				type: 'number',
				description: 'Minimum order subtotal required at checkout before order placement is permitted.',
				required: false,
				defaultValue: 5.0
			},
			{
				key: 'restrictedDestinationNotice',
				label: 'Restricted Destination Advisory Notice',
				type: 'string',
				description: 'Notice shown to buyers regarding high-risk postal destinations.',
				required: false,
				defaultValue: DEFAULT_SHIPPING_RATES.restrictedDestinationNotice
			}
		];
	}

	validateConfig(rawConfig: unknown): {
		valid: boolean;
		normalized: ShippingRateConfig;
		errors?: string[];
	} {
		const defaults = this.getDefaultConfig();
		if (!rawConfig || typeof rawConfig !== 'object') {
			return {
				valid: false,
				normalized: defaults,
				errors: ['Configuration must be a valid JSON object.']
			};
		}

		const candidate = rawConfig as Partial<ShippingRateConfig>;
		const errors: string[] = [];

		let options: ShippingRateOption[] = [];
		if (Array.isArray(candidate.options) && candidate.options.length > 0) {
			for (const opt of candidate.options) {
				if (opt && typeof opt === 'object' && typeof opt.id === 'string' && typeof opt.label === 'string') {
					const amount = Number(opt.amount);
					if (Number.isFinite(amount) && amount >= 0) {
						options.push({
							id: opt.id.trim() || 'standard',
							label: opt.label.trim() || 'Standard Delivery',
							amount: Number(amount.toFixed(2))
						});
					} else {
						errors.push(`Shipping option "${opt.id}" has an invalid amount.`);
					}
				}
			}
		}

		if (options.length === 0) {
			options = [...DEFAULT_SHIPPING_RATE_OPTIONS];
		}

		const ukRate = Number.isFinite(Number(candidate.ukRate)) && Number(candidate.ukRate) >= 0
			? Number(Number(candidate.ukRate).toFixed(2))
			: defaults.ukRate;
		const europeRate = Number.isFinite(Number(candidate.europeRate)) && Number(candidate.europeRate) >= 0
			? Number(Number(candidate.europeRate).toFixed(2))
			: defaults.europeRate;
		const restOfWorldRate =
			Number.isFinite(Number(candidate.restOfWorldRate)) && Number(candidate.restOfWorldRate) >= 0
				? Number(Number(candidate.restOfWorldRate).toFixed(2))
				: defaults.restOfWorldRate;
		const minimumBundleValue =
			candidate.minimumBundleValue !== undefined &&
			Number.isFinite(Number(candidate.minimumBundleValue)) &&
			Number(candidate.minimumBundleValue) >= 0
				? Number(Number(candidate.minimumBundleValue).toFixed(2))
				: defaults.minimumBundleValue;

		const normalized: ShippingRateConfig = {
			options,
			ukRate,
			europeRate,
			restOfWorldRate,
			currency: typeof candidate.currency === 'string' && candidate.currency.trim()
				? candidate.currency.trim().toUpperCase()
				: defaults.currency,
			restrictedDestinationNotice:
				typeof candidate.restrictedDestinationNotice === 'string'
					? candidate.restrictedDestinationNotice
					: defaults.restrictedDestinationNotice,
			minimumBundleValue
		};

		return {
			valid: errors.length === 0,
			normalized,
			errors: errors.length > 0 ? errors : undefined
		};
	}

	async getShippingOptions(
		context: ShippingRateContext,
		config: ShippingRateConfig
	): Promise<ShippingOptionResult[]> {
		const { normalized } = this.validateConfig(config);
		const cc = context?.shippingAddress?.countryCode?.trim().toUpperCase() || '';
		let options = normalized.options;
		if (cc) {
			const filtered = normalized.options.filter((opt) => {
				const idLow = opt.id.toLowerCase();
				if (idLow.startsWith('uk') || /\buk\b/i.test(opt.label)) {
					return UK_COUNTRY_CODES.has(cc);
				}
				if (idLow.startsWith('europe') || idLow === 'eu' || /\beurope\b/i.test(opt.label)) {
					return EUROPE_COUNTRY_CODES.has(cc);
				}
				if (idLow === 'row' || /rest of (the )?world/i.test(opt.label)) {
					return !UK_COUNTRY_CODES.has(cc) && !EUROPE_COUNTRY_CODES.has(cc);
				}
				return true;
			});
			options = filtered.length > 0
				? filtered
				: [
						{
							id: 'row',
							label: 'Royal Mail (Rest of the World)',
							amount: Number(normalized.restOfWorldRate.toFixed(2))
						}
					];
		}
		return options.map((opt) => ({
			id: opt.id,
			label: opt.label,
			amount: Number(opt.amount.toFixed(2))
		}));
	}

	getMinimumBundleValue(config: ShippingRateConfig): number {
		const { normalized } = this.validateConfig(config);
		return normalized.minimumBundleValue ?? 0;
	}
}
