// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import nodemailer from 'nodemailer';
import { getStorefrontConfigPayload } from './db';
import { isTestEnvironment } from './utils/runtimeEnv';

export interface DevOutboxEmail {
	id: string;
	to: string;
	subject: string;
	text: string;
	html?: string;
	verificationCode?: string;
	createdAt: string;
}

export interface EmailHealthStatus {
	smtpConfigured: boolean;
	webhookConfigured: boolean;
	devPreviewEnabled: boolean;
	lastSentAt: string | null;
	lastError: { message: string; timestamp: string } | null;
	failedCount: number;
}

const devOutbox: DevOutboxEmail[] = [];
let lastEmailSentAt: string | null = null;
let lastEmailError: { message: string; timestamp: string } | null = null;
let emailFailedCount = 0;

export function getEmailHealthStatus(): EmailHealthStatus {
	return {
		smtpConfigured: Boolean(resolveSmtpConfig()),
		webhookConfigured: Boolean(process.env.SMTP_WEBHOOK_URL?.trim()),
		devPreviewEnabled: isDevEmailPreviewEnabled(),
		lastSentAt: lastEmailSentAt,
		lastError: lastEmailError,
		failedCount: emailFailedCount
	};
}

export function recordEmailErrorForTesting(message: string | null): void {
	if (message === null) {
		lastEmailError = null;
		emailFailedCount = 0;
		lastEmailSentAt = null;
	} else {
		lastEmailError = { message, timestamp: new Date().toISOString() };
		emailFailedCount += 1;
	}
}

export function isDevEmailPreviewEnabled(): boolean {
	return process.env.NODE_ENV !== 'production';
}

export function interpolateEmailTemplate(
	template: string,
	vars: Record<string, string | number | undefined | null>
): string {
	return template.replace(/\{(\w+)\}/g, (match, key) => {
		const val = vars[key];
		return val !== undefined && val !== null ? String(val) : match;
	});
}

export function getLatestDevVerificationCode(email: string): string | null {
	if (!isDevEmailPreviewEnabled()) return null;
	const clean = email.trim().toLowerCase();
	const found = devOutbox.find(
		(m) => m.to.toLowerCase() === clean && Boolean(m.verificationCode)
	);
	return found?.verificationCode ?? null;
}

export function getDevOutboxForEmail(email: string): DevOutboxEmail[] {
	if (!isDevEmailPreviewEnabled()) return [];
	const clean = email.trim().toLowerCase();
	return devOutbox.filter((m) => m.to.toLowerCase() === clean).slice(0, 10);
}

export function resolveSmtpConfig(): {
	host: string;
	port: number;
	secure: boolean;
	auth?: { user: string; pass: string };
	from: string;
} | null {
	let host = process.env.SMTP_HOST?.trim();
	let port = parseInt(process.env.SMTP_PORT || '587', 10);
	let secure = process.env.SMTP_SECURE === 'true' || port === 465;
	let user = process.env.SMTP_USER?.trim();
	let pass = process.env.SMTP_PASS?.trim();
	let from = process.env.SMTP_FROM?.trim();

	// Check DB-backed smtpConfig if not fully defined in .env
	try {
		const payload = getStorefrontConfigPayload();
		if (payload.smtpConfig) {
			if (!host && payload.smtpConfig.host?.trim()) {
				host = payload.smtpConfig.host.trim();
			}
			if (isNaN(port) || port <= 0 || !process.env.SMTP_PORT) {
				if (payload.smtpConfig.port && payload.smtpConfig.port > 0) {
					port = payload.smtpConfig.port;
				}
			}
			if (payload.smtpConfig.secure !== undefined && !process.env.SMTP_SECURE) {
				secure = payload.smtpConfig.secure;
			}
			if (!user && payload.smtpConfig.user?.trim()) {
				user = payload.smtpConfig.user.trim();
			}
			if (!pass && payload.smtpConfig.pass?.trim()) {
				pass = payload.smtpConfig.pass.trim();
			}
			if (!from && payload.smtpConfig.from?.trim()) {
				from = payload.smtpConfig.from.trim();
			}
		}
	} catch {}

	if (!host) return null;

	if (isNaN(port) || port <= 0) port = 587;
	if (port === 993) {
		console.warn(
			'[Omnix Storefront Email] Port 993 is IMAP SSL, not SMTP. Auto-switching to port 465 for SMTP SSL.'
		);
		port = 465;
	}

	if (port === 465) {
		secure = true;
	}

	if (!from) {
		from = user ? `Omnix Storefront <${user}>` : 'no-reply@omnix.local';
	}
	if (user && !from.includes('@')) {
		from = `"${from.replace(/"/g, '')}" <${user}>`;
	}

	return {
		host,
		port,
		secure,
		auth: user && pass ? { user, pass } : undefined,
		from
	};
}

export async function sendTransactionalEmail(params: {
	to: string;
	subject: string;
	text: string;
	html?: string;
	verificationCode?: string;
}): Promise<void> {
	const entry: DevOutboxEmail = {
		id: `eml_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
		to: params.to.trim(),
		subject: params.subject,
		text: params.text,
		html: params.html,
		verificationCode: params.verificationCode,
		createdAt: new Date().toISOString()
	};

	if (isDevEmailPreviewEnabled()) {
		devOutbox.unshift(entry);
		if (devOutbox.length > 100) {
			devOutbox.length = 100;
		}
		if (!isTestEnvironment()) {
			console.info(
				`[Omnix Storefront Email] To: ${entry.to} | Subject: ${entry.subject}${
					entry.verificationCode ? ` | Code: ${entry.verificationCode}` : ''
				}`
			);
		}
	}

	// Dispatch via SMTP if configured
	const smtpConfig = resolveSmtpConfig();
	if (smtpConfig && !isTestEnvironment()) {
		try {
			const transporter = nodemailer.createTransport({
				host: smtpConfig.host,
				port: smtpConfig.port,
				secure: smtpConfig.secure,
				auth: smtpConfig.auth
			});

			await transporter.sendMail({
				from: smtpConfig.from,
				to: entry.to,
				subject: entry.subject,
				text: entry.text,
				...(entry.html ? { html: entry.html } : {})
			});
			lastEmailSentAt = entry.createdAt;
			lastEmailError = null;
			console.info(
				`[Omnix Storefront Email] Successfully sent email to ${entry.to} via SMTP (${smtpConfig.host}:${smtpConfig.port})`
			);
		} catch (err) {
			emailFailedCount += 1;
			lastEmailError = {
				message: err instanceof Error ? err.message : String(err),
				timestamp: new Date().toISOString()
			};
			console.error('[Omnix Storefront Email] Failed to send email via SMTP:', err);
		}
	}

	const webhookUrl = process.env.SMTP_WEBHOOK_URL;
	if (webhookUrl) {
		try {
			const res = await fetch(webhookUrl, {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					...(process.env.SMTP_WEBHOOK_SECRET
						? { Authorization: `Bearer ${process.env.SMTP_WEBHOOK_SECRET}` }
						: {})
				},
				body: JSON.stringify(entry),
				signal: AbortSignal.timeout(10_000)
			});
			if (!res.ok) {
				throw new Error(`Webhook HTTP ${res.status}`);
			}
			lastEmailSentAt = entry.createdAt;
			lastEmailError = null;
		} catch (err) {
			emailFailedCount += 1;
			lastEmailError = {
				message: err instanceof Error ? err.message : String(err),
				timestamp: new Date().toISOString()
			};
			console.error('[Omnix Storefront Email] Failed to dispatch via SMTP_WEBHOOK_URL:', err);
		}
	}
}

export async function sendTestEmail(recipient: string): Promise<{ success: boolean; message: string; host?: string; port?: number }> {
	const cleanTo = recipient.trim();
	if (!cleanTo || !cleanTo.includes('@')) {
		throw new Error('A valid recipient email address is required.');
	}

	const smtpConfig = resolveSmtpConfig();
	if (!smtpConfig) {
		throw new Error('SMTP is not configured. Please fill in the SMTP Host and credentials in settings.');
	}

	const transporter = nodemailer.createTransport({
		host: smtpConfig.host,
		port: smtpConfig.port,
		secure: smtpConfig.secure,
		auth: smtpConfig.auth
	});

	await transporter.verify();

	const info = await transporter.sendMail({
		from: smtpConfig.from,
		to: cleanTo,
		subject: 'Omnix Storefront — SMTP Test Email',
		text: `Hello,\n\nThis is a test email sent from your Omnix Storefront to verify SMTP relay functionality.\n\nRelay Host: ${smtpConfig.host}:${smtpConfig.port}\nSecure SSL: ${smtpConfig.secure}\nFrom: ${smtpConfig.from}\nSent At: ${new Date().toISOString()}\n\nIf you received this message, your email configuration is working properly!`
	});

	lastEmailSentAt = new Date().toISOString();
	lastEmailError = null;

	console.info(`[Omnix Storefront Email] Successfully sent test email to ${cleanTo} via ${smtpConfig.host}:${smtpConfig.port}`);

	return {
		success: true,
		message: `Test email successfully delivered to ${cleanTo} via ${smtpConfig.host}:${smtpConfig.port} (Message ID: ${info.messageId})`,
		host: smtpConfig.host,
		port: smtpConfig.port
	};
}

