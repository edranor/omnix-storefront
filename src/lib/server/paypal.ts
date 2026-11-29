// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

// ============================================================================
// PayPal REST API Client (Orders v2 - Standard Checkout)
// Supports Sandbox and Production (configured via Database or .env)
// ============================================================================

import { getStorefrontConfigPayload } from './db';

let cachedToken: { token: string; expiresAt: number; key: string } | null = null;

function resolvePayPalConfig(): {
	environment: 'sandbox' | 'production';
	baseUrl: string;
	clientId: string;
	clientSecret: string;
	webhookId: string;
} {
	let env = (process.env.PAYPAL_ENVIRONMENT || '').trim().toLowerCase();
	let clientId = (process.env.PAYPAL_CLIENT_ID || '').trim();
	let clientSecret = (process.env.PAYPAL_CLIENT_SECRET || '').trim();
	let webhookId = (process.env.PAYPAL_WEBHOOK_ID || '').trim();

	// Check DB-backed paymentMethods config if not set in .env
	try {
		const payload = getStorefrontConfigPayload();
		if (payload.paymentMethods) {
			if (!clientId && payload.paymentMethods.paypalClientId?.trim()) {
				clientId = payload.paymentMethods.paypalClientId.trim();
			}
			if (!clientSecret && payload.paymentMethods.paypalClientSecret?.trim()) {
				clientSecret = payload.paymentMethods.paypalClientSecret.trim();
			}
			if (!webhookId && payload.paymentMethods.paypalWebhookId?.trim()) {
				webhookId = payload.paymentMethods.paypalWebhookId.trim();
			}
			if (!env && payload.paymentMethods.paypalEnvironment?.trim()) {
				env = payload.paymentMethods.paypalEnvironment.trim().toLowerCase();
			}
		}
	} catch {}

	const isProd = env === 'production';
	return {
		environment: isProd ? 'production' : 'sandbox',
		baseUrl: isProd ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com',
		clientId,
		clientSecret,
		webhookId
	};
}

export function isPayPalConfigured(): boolean {
	const cfg = resolvePayPalConfig();
	return Boolean(cfg.clientId && cfg.clientSecret);
}

export function getPayPalClientId(): string {
	return resolvePayPalConfig().clientId;
}

export function getPayPalEnvironment(): 'sandbox' | 'production' {
	return resolvePayPalConfig().environment;
}

export function getPayPalWebhookId(): string {
	return resolvePayPalConfig().webhookId;
}

export function isPayPalWebhookConfigured(): boolean {
	const cfg = resolvePayPalConfig();
	return Boolean(cfg.clientId && cfg.clientSecret && cfg.webhookId);
}

/**
 * Fetch OAuth 2.0 Access Token using Client ID and Secret
 */
async function getAccessToken(): Promise<string> {
	const cfg = resolvePayPalConfig();
	if (!cfg.clientId || !cfg.clientSecret) {
		throw new Error('PayPal credentials (PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET) are not configured.');
	}

	const cacheKey = `${cfg.clientId}:${cfg.environment}`;
	const now = Date.now();
	if (cachedToken && cachedToken.key === cacheKey && cachedToken.expiresAt > now + 60_000) {
		return cachedToken.token;
	}

	const credentials = Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString('base64');
	const res = await fetch(`${cfg.baseUrl}/v1/oauth2/token`, {
		method: 'POST',
		headers: {
			Authorization: `Basic ${credentials}`,
			'Content-Type': 'application/x-www-form-urlencoded'
		},
		body: 'grant_type=client_credentials',
		signal: AbortSignal.timeout(15_000)
	});

	if (!res.ok) {
		const errorText = await res.text();
		throw new Error(`Failed to obtain PayPal access token: [${res.status}] ${errorText}`);
	}

	const data = (await res.json()) as { access_token: string; expires_in: number };
	cachedToken = {
		token: data.access_token,
		expiresAt: now + data.expires_in * 1000,
		key: cacheKey
	};

	return cachedToken.token;
}

export interface PayPalShippingAddressInput {
	recipientName?: string | null;
	line1?: string | null;
	line2?: string | null;
	city?: string | null;
	county?: string | null;
	postcode?: string | null;
	countryCode?: string | null;
}

export interface CreateOrderParams {
	orderId: string;
	orderNumber: string;
	amount: number;
	currency: string;
	description?: string;
	customerName?: string | null;
	customerEmail?: string | null;
	shippingAddress?: PayPalShippingAddressInput | null;
}

function toCleanString(val: unknown): string {
	if (typeof val === 'string') return val.trim();
	if (typeof val === 'number' && Number.isFinite(val)) return String(val);
	return '';
}

function splitFullName(rawName: unknown): { given_name: string; surname?: string } | null {
	const cleaned = toCleanString(rawName).replace(/\s+/g, ' ');
	if (!cleaned) return null;
	const parts = cleaned.split(' ');
	const given_name = parts[0].slice(0, 140);
	const surname = parts.slice(1).join(' ').trim().slice(0, 140);
	return surname ? { given_name, surname } : { given_name };
}

function buildPayPalAddress(addr: PayPalShippingAddressInput | null | undefined): Record<string, string> | null {
	if (!addr) return null;
	let countryCode = toCleanString(addr.countryCode).toUpperCase();
	if (countryCode === 'UK') countryCode = 'GB';
	const line1 = toCleanString(addr.line1).slice(0, 300);
	if (!/^[A-Z]{2}$/.test(countryCode) || !line1) {
		return null;
	}
	const result: Record<string, string> = {
		address_line_1: line1,
		country_code: countryCode
	};
	const line2 = toCleanString(addr.line2).slice(0, 300);
	if (line2) result.address_line_2 = line2;
	const city = toCleanString(addr.city).slice(0, 120);
	if (city) result.admin_area_2 = city;
	const county = toCleanString(addr.county).slice(0, 300);
	if (county) result.admin_area_1 = county;
	const postcode = toCleanString(addr.postcode).slice(0, 60);
	if (postcode) result.postal_code = postcode;
	return result;
}

export function buildPayPalOrderPayload(params: CreateOrderParams): Record<string, unknown> {
	const paypalAddress = buildPayPalAddress(params.shippingAddress);
	const fullName = (
		toCleanString(params.shippingAddress?.recipientName) || toCleanString(params.customerName)
	).slice(0, 300);
	const splitName = splitFullName(fullName);
	const email = toCleanString(params.customerEmail).slice(0, 254);

	const purchaseUnit: Record<string, unknown> = {
		reference_id: params.orderId,
		custom_id: params.orderNumber,
		description: params.description || `Order ${params.orderNumber}`,
		amount: {
			currency_code: params.currency.toUpperCase(),
			value: params.amount.toFixed(2)
		}
	};

	if (paypalAddress) {
		purchaseUnit.shipping = {
			...(fullName ? { name: { full_name: fullName } } : {}),
			address: paypalAddress
		};
	}

	const payer: Record<string, unknown> = {};
	if (email && email.includes('@')) {
		payer.email_address = email;
	}
	if (splitName) {
		payer.name = splitName;
	}
	if (paypalAddress) {
		payer.address = paypalAddress;
	}

	return {
		intent: 'CAPTURE',
		purchase_units: [purchaseUnit],
		...(Object.keys(payer).length > 0 ? { payer } : {}),
		application_context: {
			user_action: 'PAY_NOW',
			shipping_preference: paypalAddress ? 'SET_PROVIDED_ADDRESS' : 'NO_SHIPPING'
		}
	};
}

/**
 * Create a PayPal Order (Intent: CAPTURE)
 */
export async function createPayPalOrder(params: CreateOrderParams): Promise<{ id: string }> {
	const token = await getAccessToken();
	const payload = buildPayPalOrderPayload(params);

	const cfg = resolvePayPalConfig();
	const res = await fetch(`${cfg.baseUrl}/v2/checkout/orders`, {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${token}`,
			'Content-Type': 'application/json'
		},
		body: JSON.stringify(payload),
		signal: AbortSignal.timeout(15_000)
	});

	if (!res.ok) {
		const errorText = await res.text();
		throw new Error(`PayPal create order failed: [${res.status}] ${errorText}`);
	}

	const data = (await res.json()) as { id: string };
	return { id: data.id };
}

export interface CaptureOrderResult {
	id: string;
	status: string;
	paymentReference: string;
	payerEmail?: string;
	referenceId?: string;
	customId?: string;
	capturedAmount?: string;
	capturedCurrency?: string;
	captureStatus?: string;
}

/**
 * Capture an approved PayPal Order
 */
export async function capturePayPalOrder(paypalOrderId: string): Promise<CaptureOrderResult> {
	const token = await getAccessToken();

	const cfg = resolvePayPalConfig();
	const res = await fetch(`${cfg.baseUrl}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}/capture`, {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${token}`,
			'Content-Type': 'application/json'
		},
		signal: AbortSignal.timeout(15_000)
	});

	if (!res.ok) {
		const errorText = await res.text();
		throw new Error(`PayPal capture order failed: [${res.status}] ${errorText}`);
	}

	const data = (await res.json()) as any;
	const purchaseUnit = data.purchase_units?.[0];
	const captureObj = purchaseUnit?.payments?.captures?.[0];
	const captureId = captureObj?.id || data.id || paypalOrderId;
	const payerEmail = data.payer?.email_address;

	return {
		id: data.id || paypalOrderId,
		status: data.status,
		paymentReference: `paypal_${captureId}`,
		payerEmail,
		referenceId: purchaseUnit?.reference_id,
		customId: captureObj?.custom_id ?? purchaseUnit?.custom_id,
		capturedAmount: captureObj?.amount?.value ?? purchaseUnit?.amount?.value,
		capturedCurrency: captureObj?.amount?.currency_code ?? purchaseUnit?.amount?.currency_code,
		captureStatus: captureObj?.status
	};
}

export interface VerifyPayPalWebhookParams {
	headers: Headers | Record<string, string | null | undefined>;
	webhookEvent: Record<string, unknown>;
	webhookId?: string;
}

function readHeader(
	headers: Headers | Record<string, string | null | undefined>,
	name: string
): string {
	if (headers instanceof Headers) {
		return (headers.get(name) || '').trim();
	}
	const target = name.toLowerCase();
	for (const [k, v] of Object.entries(headers)) {
		if (k.toLowerCase() === target && typeof v === 'string') {
			return v.trim();
		}
	}
	return '';
}

/**
 * Verify a PayPal webhook delivery signature using PayPal's
 * `/v1/notifications/verify-webhook-signature` API.
 */
export async function verifyPayPalWebhookSignature(
	params: VerifyPayPalWebhookParams
): Promise<boolean> {
	const cfg = resolvePayPalConfig();
	const webhookId = (params.webhookId ?? cfg.webhookId).trim();
	if (!webhookId) {
		return false;
	}

	const authAlgo = readHeader(params.headers, 'paypal-auth-algo');
	const certUrl = readHeader(params.headers, 'paypal-cert-url');
	const transmissionId = readHeader(params.headers, 'paypal-transmission-id');
	const transmissionSig = readHeader(params.headers, 'paypal-transmission-sig');
	const transmissionTime = readHeader(params.headers, 'paypal-transmission-time');

	if (!authAlgo || !certUrl || !transmissionId || !transmissionSig || !transmissionTime) {
		return false;
	}

	const token = await getAccessToken();
	const res = await fetch(`${cfg.baseUrl}/v1/notifications/verify-webhook-signature`, {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${token}`,
			'Content-Type': 'application/json'
		},
		body: JSON.stringify({
			auth_algo: authAlgo,
			cert_url: certUrl,
			transmission_id: transmissionId,
			transmission_sig: transmissionSig,
			transmission_time: transmissionTime,
			webhook_id: webhookId,
			webhook_event: params.webhookEvent
		}),
		signal: AbortSignal.timeout(15_000)
	});

	if (!res.ok) {
		const errorText = await res.text();
		throw new Error(`PayPal webhook signature verification failed: [${res.status}] ${errorText}`);
	}

	const data = (await res.json()) as { verification_status?: string };
	return data.verification_status === 'SUCCESS';
}
