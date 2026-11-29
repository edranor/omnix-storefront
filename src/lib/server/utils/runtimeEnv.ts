// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Centralized runtime environment check for test-only behaviors
 * (such as using an in-memory SQLite DB or bypassing external SMTP delivery).
 */
export function isTestEnvironment(): boolean {
	return process.env.NODE_ENV === 'test' || process.env.VITEST === 'true';
}
