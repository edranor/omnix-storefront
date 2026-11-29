// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

export const ANNOUNCEMENT_STYLES = ['INFO', 'PROMO', 'NOTICE'] as const;
export type AnnouncementStyle = (typeof ANNOUNCEMENT_STYLES)[number];

export function normalizeAnnouncementStyle(raw: unknown): AnnouncementStyle {
	const upper = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
	return (ANNOUNCEMENT_STYLES as readonly string[]).includes(upper)
		? (upper as AnnouncementStyle)
		: 'INFO';
}

export function sanitizeAnnouncementLinkUrl(raw: unknown): string | null {
	if (typeof raw !== 'string') return null;
	const trimmed = raw.trim();
	if (!trimmed) return null;

	// Reject control characters that browsers may strip during URL parsing
	if (/[\u0000-\u001F\u007F]/.test(trimmed)) return null;

	if (trimmed.startsWith('/')) {
		if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) return null;
		try {
			const parsed = new URL(trimmed, 'https://example.invalid');
			if (parsed.origin !== 'https://example.invalid') return null;
			return trimmed;
		} catch {
			return null;
		}
	}

	try {
		const parsed = new URL(trimmed);
		if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.hostname) {
			return trimmed;
		}
	} catch {
		return null;
	}

	return null;
}

export function sanitizeAnnouncementExpiresAt(raw: unknown): string | null {
	if (typeof raw !== 'string') return null;
	const trimmed = raw.trim();
	if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
	const parsed = new Date(`${trimmed}T00:00:00Z`);
	if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== trimmed) {
		return null;
	}
	return trimmed;
}

export function isAnnouncementExpired(
	expiresAt: string | null | undefined,
	now: Date = new Date()
): boolean {
	const validDate = sanitizeAnnouncementExpiresAt(expiresAt);
	if (!validDate) return false;
	const todayIso = now.toISOString().slice(0, 10);
	return todayIso > validDate;
}
