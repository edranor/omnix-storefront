// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { PageServerLoad } from './$types';
import { getDb } from '$lib/server/db';
import { isPayPalConfigured, getPayPalClientId, getPayPalEnvironment } from '$lib/server/paypal';
import { pluginRegistry } from '$lib/server/plugins/PluginRegistry';
import type { FixedRateTaxPluginConfig } from '$lib/server/plugins/tax/FixedRateTaxPlugin';
import type { NoopTaxPluginConfig } from '$lib/server/plugins/tax/NoopTaxPlugin';
import type { CheckoutTaxConfig } from '$lib/utils/checkoutState';

export const load: PageServerLoad = async () => {
	const paypalAvailable = isPayPalConfigured();
	const db = getDb();
	const { plugin: taxPlugin, config: taxPluginConfig } = pluginRegistry.getActiveTaxPlugin(db);
	const { normalized } = taxPlugin.validateConfig(taxPluginConfig);

	let tax: CheckoutTaxConfig;
	if (taxPlugin.id === 'tax:fixed-rate') {
		const fixed = normalized as FixedRateTaxPluginConfig;
		tax = {
			pluginId: taxPlugin.id,
			label: fixed.label,
			ratePercent: fixed.ratePercent,
			applyToCountries: fixed.applyToCountries ?? [],
			taxShipping: Boolean(fixed.taxShipping)
		};
	} else {
		const noop = normalized as NoopTaxPluginConfig;
		tax = {
			pluginId: taxPlugin.id,
			label: noop.label || 'Exempt',
			ratePercent: 0,
			applyToCountries: [],
			taxShipping: false
		};
	}

	return {
		paypal: {
			available: paypalAvailable,
			clientId: paypalAvailable ? getPayPalClientId() : null,
			environment: getPayPalEnvironment()
		},
		tax
	};
};
