// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ListingItemDetails } from '$lib/server/adapters/StoreAdapter';
import { getDisplayFaceValue } from './numismatics';

/**
 * Converts a string into a URL-friendly slug.
 */
export function slugify(text: string): string {
	if (!text) return '';
	return text
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '') // remove diacritics
		.toLowerCase()
		.replace(/£/g, '-pound-')
		.replace(/[$€]/g, ' ')
		.replace(/[^a-z0-9]+/g, '-') // replace non-alphanumeric with hyphens
		.replace(/-+/g, '-') // collapse consecutive hyphens
		.replace(/^-+|-+$/g, ''); // trim leading and trailing hyphens
}

/**
 * Derives a clean numismatic slug from structured item fields:
 * <country> <face_value_inscription | face_value> <year> <additional_text>
 * Falls back to raw title if structured specifics are absent.
 */
export function deriveListingSlug(item?: Partial<ListingItemDetails> | null): string {
	if (!item) return '';

	const hasSpecifics = Boolean(
		item.faceValueInscription || item.faceValue || item.issueYear || item.additionalText
	);

	if (hasSpecifics) {
		const parts = [
			item.countryName || item.countryCode,
			getDisplayFaceValue(item),
			item.issueYear ? String(item.issueYear) : null,
			item.additionalText
		].filter(Boolean);

		if (parts.length > 0) {
			return slugify(parts.join(' '));
		}
	}

	return slugify(item.title || '');
}

