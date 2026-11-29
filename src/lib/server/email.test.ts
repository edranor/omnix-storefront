// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { resolveSmtpConfig } from './email';

describe('email service configuration', () => {
	const origEnv = { ...process.env };

	beforeEach(() => {
		process.env = { ...origEnv };
		delete process.env.SMTP_HOST;
		delete process.env.SMTP_PORT;
		delete process.env.SMTP_USER;
		delete process.env.SMTP_PASS;
		delete process.env.SMTP_SECURE;
		delete process.env.SMTP_FROM;
	});

	afterEach(() => {
		process.env = { ...origEnv };
	});

	it('returns null when SMTP_HOST is not set', () => {
		expect(resolveSmtpConfig()).toBeNull();
	});

	it('resolves SMTP config and auto-corrects port 993 to 465', () => {
		process.env.SMTP_HOST = 'smtp.example.com';
		process.env.SMTP_PORT = '993';
		process.env.SMTP_USER = 'collector@example.com';
		process.env.SMTP_PASS = 'secret123';
		process.env.SMTP_FROM = 'Omnix Storefront';

		const config = resolveSmtpConfig();
		expect(config).not.toBeNull();
		expect(config?.host).toBe('smtp.example.com');
		expect(config?.port).toBe(465);
		expect(config?.secure).toBe(true);
		expect(config?.auth).toEqual({ user: 'collector@example.com', pass: 'secret123' });
		expect(config?.from).toBe('"Omnix Storefront" <collector@example.com>');
	});

	it('preserves existing email address in SMTP_FROM', () => {
		process.env.SMTP_HOST = 'smtp.example.com';
		process.env.SMTP_PORT = '587';
		process.env.SMTP_USER = 'collector@example.com';
		process.env.SMTP_PASS = 'secret123';
		process.env.SMTP_FROM = 'Store <info@example.com>';

		const config = resolveSmtpConfig();
		expect(config).not.toBeNull();
		expect(config?.port).toBe(587);
		expect(config?.secure).toBe(false);
		expect(config?.from).toBe('Store <info@example.com>');
	});
});
