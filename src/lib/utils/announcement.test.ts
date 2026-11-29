// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
	isAnnouncementExpired,
	normalizeAnnouncementStyle,
	sanitizeAnnouncementExpiresAt,
	sanitizeAnnouncementLinkUrl
} from './announcement';

describe('announcement utilities', () => {
	it('normalizes announcement styles to allowed values', () => {
		expect(normalizeAnnouncementStyle('promo')).toBe('PROMO');
		expect(normalizeAnnouncementStyle(' NOTICE ')).toBe('NOTICE');
		expect(normalizeAnnouncementStyle('INFO')).toBe('INFO');
		expect(normalizeAnnouncementStyle('INVALID')).toBe('INFO');
		expect(normalizeAnnouncementStyle(null)).toBe('INFO');
	});

	it('sanitizes relative and http(s) URLs while rejecting open-redirect and unsafe schemes', () => {
		expect(sanitizeAnnouncementLinkUrl('/terms')).toBe('/terms');
		expect(sanitizeAnnouncementLinkUrl('/catalog?country=GB#top')).toBe('/catalog?country=GB#top');
		expect(sanitizeAnnouncementLinkUrl('https://example.com/sale')).toBe('https://example.com/sale');
		expect(sanitizeAnnouncementLinkUrl('http://example.com')).toBe('http://example.com');

		expect(sanitizeAnnouncementLinkUrl('//evil.com')).toBeNull();
		expect(sanitizeAnnouncementLinkUrl('/\\evil.com')).toBeNull();
		expect(sanitizeAnnouncementLinkUrl('javascript:alert(1)')).toBeNull();
		expect(sanitizeAnnouncementLinkUrl('data:text/html,<h1>x</h1>')).toBeNull();
		expect(sanitizeAnnouncementLinkUrl('https://')).toBeNull();
		expect(sanitizeAnnouncementLinkUrl('/terms\r\n')).toBe('/terms');
		expect(sanitizeAnnouncementLinkUrl('/terms\nfoo')).toBeNull();
		expect(sanitizeAnnouncementLinkUrl('   ')).toBeNull();
	});

	it('validates real calendar dates for expiresAt and evaluates expiry accurately', () => {
		expect(sanitizeAnnouncementExpiresAt('2026-12-31')).toBe('2026-12-31');
		expect(sanitizeAnnouncementExpiresAt('2024-02-29')).toBe('2024-02-29');

		expect(sanitizeAnnouncementExpiresAt('2026-02-29')).toBeNull();
		expect(sanitizeAnnouncementExpiresAt('2026-02-31')).toBeNull();
		expect(sanitizeAnnouncementExpiresAt('2026-99-99')).toBeNull();
		expect(sanitizeAnnouncementExpiresAt('not-a-date')).toBeNull();

		const refDate = new Date('2026-11-25T12:00:00Z');
		expect(isAnnouncementExpired('2026-11-24', refDate)).toBe(true);
		expect(isAnnouncementExpired('2026-11-25', refDate)).toBe(false);
		expect(isAnnouncementExpired('2026-11-26', refDate)).toBe(false);
		expect(isAnnouncementExpired(null, refDate)).toBe(false);
	});
});
