// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

// ============================================================================
// Public Storefront URL Helper
// Resolves the public base URL from:
// 1. Database-backed Storefront Config (configured from BackOffice)
// 2. Incoming Request URL / origin (if provided)
// 3. process.env.PUBLIC_STOREFRONT_URL
// 4. Fallback default
// ============================================================================

import { getStorefrontConfigPayload } from './db';

const DEFAULT_FALLBACK_URL = 'https://coins.example.co.uk';

export function getPublicStorefrontUrl(request?: Request): string {
	try {
		const payload = getStorefrontConfigPayload();
		if (payload.branding.publicUrl?.trim()) {
			return payload.branding.publicUrl.trim().replace(/\/$/, '');
		}
	} catch {}

	if (request) {
		try {
			const parsed = new URL(request.url);
			if (parsed.origin && !parsed.origin.includes('undefined')) {
				return parsed.origin.replace(/\/$/, '');
			}
		} catch {}
	}

	const envUrl = process.env.PUBLIC_STOREFRONT_URL?.trim();
	if (envUrl) {
		return envUrl.replace(/\/$/, '');
	}

	return DEFAULT_FALLBACK_URL;
}
