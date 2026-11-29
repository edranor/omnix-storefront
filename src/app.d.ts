// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		// interface Error {}
		interface Locals {
			customer: import('$lib/server/auth/customerAuth').SafeCustomer | null;
		}
		// interface PageData {}
		// interface PageState {}
		interface Platform {
			env?: {
				DB?: unknown;
				R2_IMAGES?: unknown;
				OMNIX_API_KEY?: string;
				EBAY_CLIENT_ID?: string;
				EBAY_CLIENT_SECRET?: string;
				EBAY_REFRESH_TOKEN?: string;
				EBAY_WEBHOOK_PUBLIC_KEY?: string;
				COLNECT_API_KEY?: string;
				COLNECT_SELLER_ID?: string;
				PUBLIC_STOREFRONT_URL?: string;
			};
		}
	}
}

export {};
