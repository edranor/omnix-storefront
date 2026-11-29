// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { and, eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from '../db/schema';
import { FlatRateShippingPlugin } from './shipping/FlatRateShippingPlugin';
import { FixedRateTaxPlugin } from './tax/FixedRateTaxPlugin';
import { NoopTaxPlugin } from './tax/NoopTaxPlugin';
import type {
	BasePlugin,
	ConfigFieldSchema,
	ShippingPlugin,
	ShippingRateConfig,
	TaxPlugin
} from './types';

export interface PluginStateDto<TConfig = unknown> {
	pluginId: string;
	pluginType: 'SHIPPING' | 'TAX';
	name: string;
	description: string;
	isEnabled: boolean;
	isDefault: boolean;
	config: TConfig;
	configSchema?: ConfigFieldSchema[];
	updatedAt: string;
}

class PluginRegistryImpl {
	private shippingPlugins = new Map<string, ShippingPlugin<any>>();
	private taxPlugins = new Map<string, TaxPlugin<any>>();

	readonly flatRateShipping = new FlatRateShippingPlugin();
	readonly noopTax = new NoopTaxPlugin();
	readonly fixedRateTax = new FixedRateTaxPlugin();

	constructor() {
		this.registerShippingPlugin(this.flatRateShipping);
		this.registerTaxPlugin(this.noopTax);
		this.registerTaxPlugin(this.fixedRateTax);
	}

	registerShippingPlugin<TConfig>(plugin: ShippingPlugin<TConfig>): void {
		this.shippingPlugins.set(plugin.id, plugin);
	}

	registerTaxPlugin<TConfig>(plugin: TaxPlugin<TConfig>): void {
		this.taxPlugins.set(plugin.id, plugin);
	}

	getRegisteredPlugin(pluginId: string): BasePlugin<any> | undefined {
		return this.shippingPlugins.get(pluginId) ?? this.taxPlugins.get(pluginId);
	}

	ensureDefaultPlugins(db: BetterSQLite3Database<typeof schema>): void {
		const now = new Date().toISOString();

		// 1. Seed 'shipping:flat-rate' (migrate from storefront_config.shipping_rates_json if available)
		const existingFlatRate = db
			.select()
			.from(schema.pluginConfig)
			.where(eq(schema.pluginConfig.pluginId, this.flatRateShipping.id))
			.get();

		if (!existingFlatRate) {
			let initialRates = this.flatRateShipping.getDefaultConfig();
			try {
				const sfRow = db
					.select({ shippingRatesJson: schema.storefrontConfig.shippingRatesJson })
					.from(schema.storefrontConfig)
					.where(eq(schema.storefrontConfig.id, 1))
					.get();
				if (sfRow?.shippingRatesJson) {
					const parsed = JSON.parse(sfRow.shippingRatesJson);
					initialRates = this.flatRateShipping.validateConfig(parsed).normalized;
				}
			} catch {}

			db.insert(schema.pluginConfig)
				.values({
					pluginId: this.flatRateShipping.id,
					pluginType: 'SHIPPING',
					name: this.flatRateShipping.name,
					description: this.flatRateShipping.description,
					isEnabled: true,
					isDefault: true,
					configJson: JSON.stringify(initialRates),
					updatedAt: now
				})
				.run();
		}

		// 2. Seed 'tax:noop' (enabled & default)
		const existingNoopTax = db
			.select()
			.from(schema.pluginConfig)
			.where(eq(schema.pluginConfig.pluginId, this.noopTax.id))
			.get();

		if (!existingNoopTax) {
			db.insert(schema.pluginConfig)
				.values({
					pluginId: this.noopTax.id,
					pluginType: 'TAX',
					name: this.noopTax.name,
					description: this.noopTax.description,
					isEnabled: true,
					isDefault: true,
					configJson: JSON.stringify(this.noopTax.getDefaultConfig()),
					updatedAt: now
				})
				.run();
		}

		// 3. Seed 'tax:fixed-rate' (disabled by default)
		const existingFixedTax = db
			.select()
			.from(schema.pluginConfig)
			.where(eq(schema.pluginConfig.pluginId, this.fixedRateTax.id))
			.get();

		if (!existingFixedTax) {
			db.insert(schema.pluginConfig)
				.values({
					pluginId: this.fixedRateTax.id,
					pluginType: 'TAX',
					name: this.fixedRateTax.name,
					description: this.fixedRateTax.description,
					isEnabled: false,
					isDefault: false,
					configJson: JSON.stringify(this.fixedRateTax.getDefaultConfig()),
					updatedAt: now
				})
				.run();
		}
	}

	getFlatRateShippingConfig(db: BetterSQLite3Database<typeof schema>): ShippingRateConfig {
		this.ensureDefaultPlugins(db);
		const row = db
			.select()
			.from(schema.pluginConfig)
			.where(eq(schema.pluginConfig.pluginId, this.flatRateShipping.id))
			.get();

		if (!row) {
			return this.flatRateShipping.getDefaultConfig();
		}

		try {
			const parsed = JSON.parse(row.configJson);
			return this.flatRateShipping.validateConfig(parsed).normalized;
		} catch {
			return this.flatRateShipping.getDefaultConfig();
		}
	}

	setFlatRateShippingConfig(
		db: BetterSQLite3Database<typeof schema>,
		partialConfig: Partial<ShippingRateConfig>
	): ShippingRateConfig {
		const current = this.getFlatRateShippingConfig(db);
		const merged: ShippingRateConfig = {
			...current,
			...partialConfig,
			options:
				Array.isArray(partialConfig.options) && partialConfig.options.length > 0
					? partialConfig.options
					: current.options
		};
		const { normalized } = this.flatRateShipping.validateConfig(merged);
		const now = new Date().toISOString();

		db.update(schema.pluginConfig)
			.set({
				configJson: JSON.stringify(normalized),
				updatedAt: now
			})
			.where(eq(schema.pluginConfig.pluginId, this.flatRateShipping.id))
			.run();

		return normalized;
	}

	getAllPlugins(db: BetterSQLite3Database<typeof schema>): PluginStateDto[] {
		this.ensureDefaultPlugins(db);
		const rows = db.select().from(schema.pluginConfig).all();
		return rows.map((r) => {
			const reg = this.getRegisteredPlugin(r.pluginId);
			let config: unknown = {};
			try {
				const raw = JSON.parse(r.configJson);
				config = reg ? reg.validateConfig(raw).normalized : raw;
			} catch {
				config = reg ? reg.getDefaultConfig() : {};
			}
			return {
				pluginId: r.pluginId,
				pluginType: r.pluginType as 'SHIPPING' | 'TAX',
				name: r.name,
				description: r.description ?? reg?.description ?? '',
				isEnabled: Boolean(r.isEnabled),
				isDefault: Boolean(r.isDefault),
				config,
				configSchema: reg?.getConfigSchema ? reg.getConfigSchema() : [],
				updatedAt: r.updatedAt
			};
		});
	}

	updatePlugin(
		db: BetterSQLite3Database<typeof schema>,
		pluginId: string,
		updates: {
			config?: unknown;
			isEnabled?: boolean;
			isDefault?: boolean;
		}
	): { success: boolean; plugin?: PluginStateDto; errors?: string[] } {
		this.ensureDefaultPlugins(db);
		const existing = db
			.select()
			.from(schema.pluginConfig)
			.where(eq(schema.pluginConfig.pluginId, pluginId))
			.get();

		if (!existing) {
			return { success: false, errors: [`Plugin "${pluginId}" is not registered.`] };
		}

		const reg = this.getRegisteredPlugin(pluginId);
		let nextConfigJson = existing.configJson;

		if (updates.config !== undefined) {
			if (reg) {
				const validation = reg.validateConfig(updates.config);
				if (!validation.valid) {
					return { success: false, errors: validation.errors };
				}
				nextConfigJson = JSON.stringify(validation.normalized);
			} else {
				nextConfigJson = JSON.stringify(updates.config);
			}
		}

		const nextEnabled = updates.isEnabled !== undefined ? updates.isEnabled : existing.isEnabled;
		const nextDefault = updates.isDefault !== undefined ? updates.isDefault : existing.isDefault;
		const now = new Date().toISOString();

		db.transaction((tx) => {
			// If setting as default for its type, unset default on other plugins of the same type
			if (nextDefault) {
				const peers = tx
					.select()
					.from(schema.pluginConfig)
					.where(eq(schema.pluginConfig.pluginType, existing.pluginType))
					.all();
				for (const peer of peers) {
					if (peer.pluginId !== pluginId && peer.isDefault) {
						tx.update(schema.pluginConfig)
							.set({ isDefault: false, updatedAt: now })
							.where(eq(schema.pluginConfig.pluginId, peer.pluginId))
							.run();
					}
				}
			}

			tx.update(schema.pluginConfig)
				.set({
					isEnabled: Boolean(nextEnabled),
					isDefault: Boolean(nextDefault),
					configJson: nextConfigJson,
					updatedAt: now
				})
				.where(eq(schema.pluginConfig.pluginId, pluginId))
				.run();

			// Keep storefront_config.shipping_rates_json mirrored when shipping:flat-rate is updated
			if (pluginId === this.flatRateShipping.id) {
				try {
					tx.update(schema.storefrontConfig)
						.set({ shippingRatesJson: nextConfigJson, updatedAt: now })
						.where(eq(schema.storefrontConfig.id, 1))
						.run();
				} catch {}
			}
		});

		const updated = this.getAllPlugins(db).find((p) => p.pluginId === pluginId)!;
		return { success: true, plugin: updated };
	}

	getActiveShippingPlugin(db: BetterSQLite3Database<typeof schema>): {
		plugin: ShippingPlugin<any>;
		config: any;
	} {
		this.ensureDefaultPlugins(db);
		const rows = db
			.select()
			.from(schema.pluginConfig)
			.where(
				and(
					eq(schema.pluginConfig.pluginType, 'SHIPPING'),
					eq(schema.pluginConfig.isEnabled, true)
				)
			)
			.all();

		const targetRow = rows.find((r) => r.isDefault) ?? rows[0];
		const plugin =
			(targetRow ? this.shippingPlugins.get(targetRow.pluginId) : undefined) ??
			this.flatRateShipping;

		let config = plugin.getDefaultConfig();
		if (targetRow) {
			try {
				config = plugin.validateConfig(JSON.parse(targetRow.configJson)).normalized;
			} catch {}
		}
		return { plugin, config };
	}

	getActiveTaxPlugin(db: BetterSQLite3Database<typeof schema>): {
		plugin: TaxPlugin<any>;
		config: any;
	} {
		this.ensureDefaultPlugins(db);
		const rows = db
			.select()
			.from(schema.pluginConfig)
			.where(
				and(eq(schema.pluginConfig.pluginType, 'TAX'), eq(schema.pluginConfig.isEnabled, true))
			)
			.all();

		const targetRow = rows.find((r) => r.isDefault) ?? rows[0];
		const plugin =
			(targetRow ? this.taxPlugins.get(targetRow.pluginId) : undefined) ?? this.noopTax;

		let config = plugin.getDefaultConfig();
		if (targetRow) {
			try {
				config = plugin.validateConfig(JSON.parse(targetRow.configJson)).normalized;
			} catch {}
		}
		return { plugin, config };
	}
}

export const pluginRegistry = new PluginRegistryImpl();
