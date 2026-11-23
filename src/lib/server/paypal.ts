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
} {
	let env = (process.env.PAYPAL_ENVIRONMENT || '').trim().toLowerCase();
	let clientId = (process.env.PAYPAL_CLIENT_ID || '').trim();
	let clientSecret = (process.env.PAYPAL_CLIENT_SECRET || '').trim();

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
		clientSecret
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

export interface CreateOrderParams {
	orderId: string;
	orderNumber: string;
	amount: number;
	currency: string;
	description?: string;
}

/**
 * Create a PayPal Order (Intent: CAPTURE)
 */
export async function createPayPalOrder(params: CreateOrderParams): Promise<{ id: string }> {
	const token = await getAccessToken();

	const payload = {
		intent: 'CAPTURE',
		purchase_units: [
			{
				reference_id: params.orderId,
				custom_id: params.orderNumber,
				description: params.description || `Order ${params.orderNumber}`,
				amount: {
					currency_code: params.currency.toUpperCase(),
					value: params.amount.toFixed(2)
				}
			}
		],
		application_context: {
			user_action: 'PAY_NOW',
			shipping_preference: 'NO_SHIPPING' // Address already captured on Storefront
		}
	};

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
