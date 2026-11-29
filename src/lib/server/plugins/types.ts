// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

export interface ShippingRateOption {
	id: string;
	label: string;
	amount: number;
}

export interface ShippingRateConfig {
	options: ShippingRateOption[];
	ukRate: number;
	europeRate: number;
	restOfWorldRate: number;
	currency: string;
	restrictedDestinationNotice: string;
	minimumBundleValue?: number;
}

export const DEFAULT_SHIPPING_RATE_OPTIONS: ShippingRateOption[] = [
	{ id: 'uk_1st', label: 'Royal Mail 1st Class (UK only)', amount: 1.25 },
	{ id: 'uk_signed', label: 'Royal Mail Signed For (UK only)', amount: 2.95 },
	{ id: 'europe', label: 'Royal Mail (Europe)', amount: 4.0 },
	{ id: 'row', label: 'Royal Mail (Rest of the World)', amount: 6.0 }
];

export const DEFAULT_SHIPPING_RATES: ShippingRateConfig = {
	options: DEFAULT_SHIPPING_RATE_OPTIONS,
	ukRate: 1.25,
	europeRate: 4.0,
	restOfWorldRate: 6.0,
	currency: 'GBP',
	restrictedDestinationNotice:
		'Unfortunately I can no longer because of losses in the post send items to Russia unless it is clearly understood that the buyer stands all losses.',
	minimumBundleValue: 5.0
};

export interface TaxCalculationContext {
	items: Array<{
		inventoryItemId: string;
		sku?: string | null;
		title: string;
		price: number;
		category?: string;
	}>;
	subtotal: number;
	shippingAmount?: number;
	shippingAddress: {
		countryCode: string;
		countryName: string;
		postcode: string;
		city?: string;
		county?: string | null;
	};
	currency: string;
}

export interface TaxCalculationResult {
	taxAmount: number;
	taxRatePercent: number;
	taxLabel: string;
	isTaxExempt: boolean;
	breakdown?: Array<{ label: string; amount: number }>;
}

export interface ShippingRateContext {
	items: Array<{
		inventoryItemId: string;
		price: number;
		weightGrams?: number;
	}>;
	subtotal: number;
	shippingAddress: {
		countryCode: string;
		countryName: string;
		postcode: string;
	};
	currency: string;
}

export interface ShippingOptionResult {
	id: string;
	label: string;
	amount: number;
	estimatedDeliveryDays?: string;
	carrier?: string;
}

export interface ConfigFieldSchema {
	key: string;
	label: string;
	type: 'string' | 'number' | 'boolean' | 'string_array';
	description?: string;
	required?: boolean;
	defaultValue?: unknown;
}

export interface BasePlugin<TConfig = Record<string, unknown>> {
	id: string;
	type: 'SHIPPING' | 'TAX';
	name: string;
	description: string;
	getDefaultConfig(): TConfig;
	getConfigSchema?(): ConfigFieldSchema[];
	validateConfig(config: unknown): { valid: boolean; normalized: TConfig; errors?: string[] };
}

export interface TaxPlugin<TConfig = Record<string, unknown>> extends BasePlugin<TConfig> {
	type: 'TAX';
	calculateTax(context: TaxCalculationContext, config: TConfig): Promise<TaxCalculationResult>;
}

export interface ShippingPlugin<TConfig = ShippingRateConfig> extends BasePlugin<TConfig> {
	type: 'SHIPPING';
	getShippingOptions(context: ShippingRateContext, config: TConfig): Promise<ShippingOptionResult[]>;
	getMinimumBundleValue(config: TConfig): number;
}
