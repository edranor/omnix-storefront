// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import type {
	ConfigFieldSchema,
	TaxCalculationContext,
	TaxCalculationResult,
	TaxPlugin
} from '../types';

export interface FixedRateTaxPluginConfig {
	label: string;
	ratePercent: number;
	applyToCountries?: string[]; // Optional ISO country codes (e.g. ['GB']); empty means all destinations
	taxShipping?: boolean;
}

/**
 * Optional fixed-rate tax plugin for VAT/sales-tax registered merchants
 * who need to apply a flat percentage tax rate on eligible orders.
 */
export class FixedRateTaxPlugin implements TaxPlugin<FixedRateTaxPluginConfig> {
	readonly id = 'tax:fixed-rate';
	readonly type = 'TAX' as const;
	readonly name = 'Fixed Rate Tax / VAT';
	readonly description =
		'Applies a configurable fixed percentage tax rate (optional destination country filter). Disabled by default.';

	getDefaultConfig(): FixedRateTaxPluginConfig {
		return {
			label: 'VAT (20%)',
			ratePercent: 20.0,
			applyToCountries: ['GB'],
			taxShipping: false
		};
	}

	getConfigSchema(): ConfigFieldSchema[] {
		return [
			{
				key: 'ratePercent',
				label: 'Tax Rate (%)',
				type: 'number',
				description: 'Standard VAT or Sales Tax rate percentage (e.g. 20.0)',
				required: true,
				defaultValue: 20.0
			},
			{
				key: 'label',
				label: 'Tax Line Label',
				type: 'string',
				description: 'Invoice and receipt line description (e.g. VAT (20%))',
				required: true,
				defaultValue: 'VAT (20%)'
			},
			{
				key: 'applyToCountries',
				label: 'Applicable Country Codes',
				type: 'string_array',
				description: 'Comma-separated 2-letter ISO country codes (e.g. GB). Leave empty for all countries.',
				required: false,
				defaultValue: ['GB']
			},
			{
				key: 'taxShipping',
				label: 'Apply Tax to Shipping / Postage',
				type: 'boolean',
				description: 'Whether to charge tax on the shipping fee in addition to goods.',
				required: false,
				defaultValue: false
			}
		];
	}

	validateConfig(rawConfig: unknown): {
		valid: boolean;
		normalized: FixedRateTaxPluginConfig;
		errors?: string[];
	} {
		const defaults = this.getDefaultConfig();
		if (!rawConfig || typeof rawConfig !== 'object') {
			return { valid: false, normalized: defaults, errors: ['Config must be an object.'] };
		}
		const candidate = rawConfig as Partial<FixedRateTaxPluginConfig>;
		const errors: string[] = [];

		const rate = Number(candidate.ratePercent);
		if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
			errors.push('ratePercent must be between 0 and 100.');
		}

		const countries = Array.isArray(candidate.applyToCountries)
			? candidate.applyToCountries
					.map((c) => String(c).trim().toUpperCase())
					.filter(Boolean)
			: defaults.applyToCountries;

		return {
			valid: errors.length === 0,
			normalized: {
				label:
					typeof candidate.label === 'string' && candidate.label.trim()
						? candidate.label.trim()
						: defaults.label,
				ratePercent: Number.isFinite(rate) && rate >= 0 && rate <= 100 ? rate : defaults.ratePercent,
				applyToCountries: countries,
				taxShipping: Boolean(candidate.taxShipping)
			},
			errors: errors.length > 0 ? errors : undefined
		};
	}

	async calculateTax(
		context: TaxCalculationContext,
		config: FixedRateTaxPluginConfig
	): Promise<TaxCalculationResult> {
		const { normalized } = this.validateConfig(config);
		const destCountry = (context.shippingAddress.countryCode || '').trim().toUpperCase();

		if (
			normalized.applyToCountries &&
			normalized.applyToCountries.length > 0 &&
			(!destCountry || !normalized.applyToCountries.includes(destCountry))
		) {
			return {
				taxAmount: 0.0,
				taxRatePercent: 0.0,
				taxLabel: 'Export / Zero-Rated',
				isTaxExempt: true
			};
		}

		const taxableBase =
			context.subtotal + (normalized.taxShipping ? (context.shippingAmount ?? 0) : 0);
		const taxAmount = Number(((taxableBase * normalized.ratePercent) / 100).toFixed(2));

		return {
			taxAmount,
			taxRatePercent: normalized.ratePercent,
			taxLabel: normalized.label,
			isTaxExempt: taxAmount === 0,
			breakdown: [{ label: normalized.label, amount: taxAmount }]
		};
	}
}
