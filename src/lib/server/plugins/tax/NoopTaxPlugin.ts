// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import type {
	ConfigFieldSchema,
	TaxCalculationContext,
	TaxCalculationResult,
	TaxPlugin
} from '../types';

export interface NoopTaxPluginConfig {
	label: string;
}

/**
 * Default tax plugin for collectors and hobbyist sellers.
 * Always returns 0.00 tax and marks the transaction as tax-exempt.
 */
export class NoopTaxPlugin implements TaxPlugin<NoopTaxPluginConfig> {
	readonly id = 'tax:noop';
	readonly type = 'TAX' as const;
	readonly name = 'No Tax / Collector Exempt (Default)';
	readonly description =
		'Default no-op tax plugin for private collectors and VAT-exempt sales. Applies zero sales tax or VAT.';

	getDefaultConfig(): NoopTaxPluginConfig {
		return {
			label: 'Exempt'
		};
	}

	getConfigSchema(): ConfigFieldSchema[] {
		return [
			{
				key: 'label',
				label: 'Exempt Tax Label',
				type: 'string',
				description: 'Display label for exempt tax (e.g. Exempt)',
				required: true,
				defaultValue: 'Exempt'
			}
		];
	}

	validateConfig(rawConfig: unknown): {
		valid: boolean;
		normalized: NoopTaxPluginConfig;
		errors?: string[];
	} {
		const defaults = this.getDefaultConfig();
		if (!rawConfig || typeof rawConfig !== 'object') {
			return { valid: true, normalized: defaults };
		}
		const candidate = rawConfig as Partial<NoopTaxPluginConfig>;
		return {
			valid: true,
			normalized: {
				label:
					typeof candidate.label === 'string' && candidate.label.trim()
						? candidate.label.trim()
						: defaults.label
			}
		};
	}

	async calculateTax(
		_context: TaxCalculationContext,
		config: NoopTaxPluginConfig
	): Promise<TaxCalculationResult> {
		const { normalized } = this.validateConfig(config);
		return {
			taxAmount: 0.0,
			taxRatePercent: 0.0,
			taxLabel: normalized.label,
			isTaxExempt: true
		};
	}
}
