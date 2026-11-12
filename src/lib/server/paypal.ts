// ============================================================================
// PayPal REST API Client (Orders v2 - Standard Checkout)
// Supports Sandbox and Production
// ============================================================================

const PAYPAL_ENV = process.env.PAYPAL_ENVIRONMENT || 'sandbox';
const PAYPAL_BASE_URL =
	PAYPAL_ENV === 'production'
		? 'https://api-m.paypal.com'
		: 'https://api-m.sandbox.paypal.com';

const CLIENT_ID = process.env.PAYPAL_CLIENT_ID || '';
const CLIENT_SECRET = process.env.PAYPAL_CLIENT_SECRET || '';

let cachedToken: { token: string; expiresAt: number } | null = null;

export function isPayPalConfigured(): boolean {
	return Boolean(CLIENT_ID && CLIENT_SECRET);
}

export function getPayPalClientId(): string {
	return CLIENT_ID;
}

export function getPayPalEnvironment(): 'sandbox' | 'production' {
	return PAYPAL_ENV === 'production' ? 'production' : 'sandbox';
}

/**
 * Fetch OAuth 2.0 Access Token using Client ID and Secret
 */
async function getAccessToken(): Promise<string> {
	if (!isPayPalConfigured()) {
		throw new Error('PayPal credentials (PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET) are not configured.');
	}

	const now = Date.now();
	if (cachedToken && cachedToken.expiresAt > now + 60_000) {
		return cachedToken.token;
	}

	const credentials = Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64');
	const res = await fetch(`${PAYPAL_BASE_URL}/v1/oauth2/token`, {
		method: 'POST',
		headers: {
			Authorization: `Basic ${credentials}`,
			'Content-Type': 'application/x-www-form-urlencoded'
		},
		body: 'grant_type=client_credentials'
	});

	if (!res.ok) {
		const errorText = await res.text();
		throw new Error(`Failed to obtain PayPal access token: [${res.status}] ${errorText}`);
	}

	const data = (await res.json()) as { access_token: string; expires_in: number };
	cachedToken = {
		token: data.access_token,
		expiresAt: now + data.expires_in * 1000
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

	const res = await fetch(`${PAYPAL_BASE_URL}/v2/checkout/orders`, {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${token}`,
			'Content-Type': 'application/json'
		},
		body: JSON.stringify(payload)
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
}

/**
 * Capture an approved PayPal Order
 */
export async function capturePayPalOrder(paypalOrderId: string): Promise<CaptureOrderResult> {
	const token = await getAccessToken();

	const res = await fetch(`${PAYPAL_BASE_URL}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}/capture`, {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${token}`,
			'Content-Type': 'application/json'
		}
	});

	if (!res.ok) {
		const errorText = await res.text();
		throw new Error(`PayPal capture order failed: [${res.status}] ${errorText}`);
	}

	const data = (await res.json()) as any;
	const captureId =
		data.purchase_units?.[0]?.payments?.captures?.[0]?.id ||
		data.id ||
		paypalOrderId;
	const payerEmail = data.payer?.email_address;

	return {
		id: data.id,
		status: data.status,
		paymentReference: `paypal_${captureId}`,
		payerEmail
	};
}
