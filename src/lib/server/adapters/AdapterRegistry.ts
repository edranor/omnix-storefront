import { ColnectAdapter } from './ColnectAdapter';
import { EbayAdapter } from './EbayAdapter';
import { ShowcaseAdapter } from './ShowcaseAdapter';
import type { StoreAdapter, StoreCapabilities } from './StoreAdapter';

export class AdapterRegistry {
	private static adapters: Map<string, StoreAdapter> = new Map<string, StoreAdapter>([
		['ebay', new EbayAdapter()],
		['colnect', new ColnectAdapter()],
		['showcase', new ShowcaseAdapter()]
	]);

	static getAdapter(adapterId: string): StoreAdapter | undefined {
		const normalized = adapterId.toLowerCase();
		if (normalized === 'direct' || normalized === 'showcase') {
			return this.adapters.get('showcase');
		}
		return this.adapters.get(normalized);
	}

	static getAllAdapters(): StoreAdapter[] {
		return Array.from(this.adapters.values());
	}

	static async getAllCapabilities(): Promise<StoreCapabilities[]> {
		const results: StoreCapabilities[] = [];
		for (const adapter of this.adapters.values()) {
			results.push(await adapter.provides());
		}
		return results;
	}
}
