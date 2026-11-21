/**
 * Centralized runtime environment check for test-only behaviors
 * (such as using an in-memory SQLite DB or bypassing external SMTP delivery).
 */
export function isTestEnvironment(): boolean {
	return process.env.NODE_ENV === 'test' || process.env.VITEST === 'true';
}
