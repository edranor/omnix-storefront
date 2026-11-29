// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it } from 'vitest';
import { getStorefrontConfigPayload, resetDbForTesting } from '../db';
import { pluginRegistry } from './PluginRegistry';

describe('Storefront Tax & Shipping Plugin Engine (plugin_config)', () => {
	beforeEach(() => {
		resetDbForTesting();
	});

	it('seeds default shipping:flat-rate and tax:noop plugins into plugin_config', () => {
		const db = resetDbForTesting();
		const plugins = pluginRegistry.getAllPlugins(db);

		const flatRate = plugins.find((p) => p.pluginId === 'shipping:flat-rate');
		expect(flatRate).toBeDefined();
		expect(flatRate?.isEnabled).toBe(true);
		expect(flatRate?.isDefault).toBe(true);
		expect(flatRate?.pluginType).toBe('SHIPPING');

		const noopTax = plugins.find((p) => p.pluginId === 'tax:noop');
		expect(noopTax).toBeDefined();
		expect(noopTax?.isEnabled).toBe(true);
		expect(noopTax?.isDefault).toBe(true);
		expect(noopTax?.pluginType).toBe('TAX');

		const fixedTax = plugins.find((p) => p.pluginId === 'tax:fixed-rate');
		expect(fixedTax).toBeDefined();
		expect(fixedTax?.isEnabled).toBe(false);
		expect(fixedTax?.isDefault).toBe(false);
	});

	it('calculates 0.00 tax via default NoopTaxPlugin', async () => {
		const db = resetDbForTesting();
		const { plugin, config } = pluginRegistry.getActiveTaxPlugin(db);
		expect(plugin.id).toBe('tax:noop');

		const result = await plugin.calculateTax(
			{
				items: [{ inventoryItemId: 'inv_1', sku: 'COIN-10001', title: '1902 Sovereign', price: 420 }],
				subtotal: 420,
				shippingAmount: 2.95,
				shippingAddress: {
					countryCode: 'GB',
					countryName: 'United Kingdom',
					postcode: 'IP33 1HF'
				},
				currency: 'GBP'
			},
			config
		);

		expect(result.taxAmount).toBe(0.0);
		expect(result.taxRatePercent).toBe(0.0);
		expect(result.isTaxExempt).toBe(true);
		expect(result.taxLabel).toBe('Exempt');
	});

	it('reads and updates FlatRateShippingPlugin rate table via plugin_config and syncs with StorefrontConfigPayload', async () => {
		const db = resetDbForTesting();
		const { plugin, config } = pluginRegistry.getActiveShippingPlugin(db);
		expect(plugin.id).toBe('shipping:flat-rate');

		const initialOptions = await plugin.getShippingOptions(
			{
				items: [{ inventoryItemId: 'inv_1', price: 15.0 }],
				subtotal: 15.0,
				shippingAddress: { countryCode: 'GB', countryName: 'United Kingdom', postcode: 'IP33 1HF' },
				currency: 'GBP'
			},
			config
		);
		expect(initialOptions).toHaveLength(2);
		expect(initialOptions[0].id).toBe('uk_1st');
		expect(initialOptions[0].amount).toBe(1.25);
		expect(initialOptions[1].id).toBe('uk_signed');
		expect(initialOptions[1].amount).toBe(2.95);

		const allOptions = await plugin.getShippingOptions(
			{
				items: [{ inventoryItemId: 'inv_1', price: 15.0 }],
				subtotal: 15.0,
				shippingAddress: { countryCode: '', countryName: '', postcode: '' },
				currency: 'GBP'
			},
			config
		);
		expect(allOptions.length).toBeGreaterThanOrEqual(4);

		const euOptions = await plugin.getShippingOptions(
			{
				items: [{ inventoryItemId: 'inv_1', price: 15.0 }],
				subtotal: 15.0,
				shippingAddress: { countryCode: 'FR', countryName: 'France', postcode: '75001' },
				currency: 'GBP'
			},
			config
		);
		expect(euOptions).toHaveLength(1);
		expect(euOptions[0].id).toBe('europe');
		expect(euOptions[0].amount).toBe(4.0);

		const usOptions = await plugin.getShippingOptions(
			{
				items: [{ inventoryItemId: 'inv_1', price: 15.0 }],
				subtotal: 15.0,
				shippingAddress: { countryCode: 'US', countryName: 'United States', postcode: '10001' },
				currency: 'GBP'
			},
			config
		);
		expect(usOptions).toHaveLength(1);
		expect(usOptions[0].id).toBe('row');
		expect(usOptions[0].amount).toBe(6.0);

		// Update shipping:flat-rate in plugin_config
		const updateRes = pluginRegistry.updatePlugin(db, 'shipping:flat-rate', {
			config: {
				options: [
					{ id: 'uk_1st', label: 'Royal Mail 1st Class', amount: 1.65 },
					{ id: 'uk_special', label: 'Royal Mail Special Delivery', amount: 7.95 }
				],
				ukRate: 1.65,
				europeRate: 4.5,
				restOfWorldRate: 6.5,
				currency: 'GBP',
				restrictedDestinationNotice: 'Test notice',
				minimumBundleValue: 10.0
			}
		});
		expect(updateRes.success).toBe(true);

		// Verify getStorefrontConfigPayload reflects the updated plugin_config rate table
		const sfPayload = getStorefrontConfigPayload(db);
		expect(sfPayload.shippingRates.ukRate).toBe(1.65);
		expect(sfPayload.shippingRates.minimumBundleValue).toBe(10.0);
		expect(sfPayload.shippingRates.options).toHaveLength(2);
		expect(sfPayload.shippingRates.options[1].id).toBe('uk_special');
		expect(sfPayload.shippingRates.options[1].amount).toBe(7.95);
	});

	it('supports FixedRateTaxPlugin when explicitly enabled as default', async () => {
		const db = resetDbForTesting();
		const updateRes = pluginRegistry.updatePlugin(db, 'tax:fixed-rate', {
			isEnabled: true,
			isDefault: true,
			config: {
				label: 'UK VAT (20%)',
				ratePercent: 20,
				applyToCountries: ['GB'],
				taxShipping: false
			}
		});
		expect(updateRes.success).toBe(true);

		const { plugin, config } = pluginRegistry.getActiveTaxPlugin(db);
		expect(plugin.id).toBe('tax:fixed-rate');

		const ukTax = await plugin.calculateTax(
			{
				items: [{ inventoryItemId: 'inv_1', title: 'Album', price: 50.0 }],
				subtotal: 50.0,
				shippingAddress: { countryCode: 'GB', countryName: 'United Kingdom', postcode: 'SW1A 1AA' },
				currency: 'GBP'
			},
			config
		);
		expect(ukTax.taxAmount).toBe(10.0);
		expect(ukTax.taxLabel).toBe('UK VAT (20%)');
		expect(ukTax.isTaxExempt).toBe(false);

		const exportTax = await plugin.calculateTax(
			{
				items: [{ inventoryItemId: 'inv_1', title: 'Album', price: 50.0 }],
				subtotal: 50.0,
				shippingAddress: { countryCode: 'US', countryName: 'United States', postcode: '10001' },
				currency: 'GBP'
			},
			config
		);
		expect(exportTax.taxAmount).toBe(0.0);
		expect(exportTax.isTaxExempt).toBe(true);

		const unknownCountryTax = await plugin.calculateTax(
			{
				items: [{ inventoryItemId: 'inv_1', title: 'Album', price: 50.0 }],
				subtotal: 50.0,
				shippingAddress: { countryCode: '', countryName: '', postcode: '' },
				currency: 'GBP'
			},
			config
		);
		expect(unknownCountryTax.taxAmount).toBe(0.0);
		expect(unknownCountryTax.isTaxExempt).toBe(true);
	});
});
