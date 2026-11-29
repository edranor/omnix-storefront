// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { getDb, resetDbForTesting } from '$lib/server/db';
import { customers, listings, orderItems, orders, syncEvents } from '$lib/server/db/schema';
import { hashPassword } from '$lib/server/auth/customerAuth';
import { POST as paypalWebhookPost } from './+server';

const VALID_PAYPAL_HEADERS = {
	'content-type': 'application/json',
	'paypal-auth-algo': 'SHA256withRSA',
	'paypal-cert-url': 'https://api.sandbox.paypal.com/v1/notifications/certs/CERT-123',
	'paypal-transmission-id': 'tx-123456',
	'paypal-transmission-sig': 'sig-valid-base64',
	'paypal-transmission-time': '2026-11-29T10:30:00Z'
};

function seedLockedPayPalOrder() {
	const db = getDb();
	const now = new Date().toISOString();
	const expires = new Date(Date.now() + 20 * 60 * 1000).toISOString();

	db.insert(customers)
		.values({
			id: 'cust_pp_1',
			email: 'buyer@example.com',
			passwordHash: hashPassword('CollectorPass123!'),
			name: 'Jane Collector',
			phone: null,
			emailVerified: true,
			status: 'ACTIVE',
			invoiceRequested: false,
			invoiceApproved: false,
			abandonedLocksCount: 2,
			createdAt: now,
			updatedAt: now
		})
		.run();

	db.insert(listings)
		.values({
			id: 'lst_pp_1',
			inventoryItemId: 'inv_pp_1',
			sku: 'COIN-9001',
			slug: '1911-sovereign-ef',
			status: 'RESERVED',
			targetChannel: 'showcase',
			askingPrice: 500,
			currency: 'GBP',
			pricingJson: '{}',
			itemJson: JSON.stringify({ title: '1911 George V Gold Sovereign EF' }),
			createdAt: now,
			updatedAt: now
		})
		.run();

	db.insert(orders)
		.values({
			id: 'ord_pp_1',
			orderNumber: 'ORD-2026-0099',
			customerId: 'cust_pp_1',
			customerEmail: 'buyer@example.com',
			customerName: 'Jane Collector',
			status: 'CHECKOUT_LOCK',
			paymentMethod: 'PAYPAL',
			paymentReference: 'paypal_pending:PP-ORDER-777',
			subtotalAmount: 500,
			shippingOptionId: 'uk_special',
			shippingLabel: 'Royal Mail Special Delivery',
			shippingAmount: 9.5,
			taxAmount: 0,
			taxLabel: 'Exempt',
			totalAmount: 509.5,
			currency: 'GBP',
			shippingAddressJson: JSON.stringify({
				recipientName: 'Jane Collector',
				line1: '10 Downing Street',
				city: 'London',
				postcode: 'SW1A 2AA',
				countryCode: 'GB',
				countryName: 'United Kingdom'
			}),
			customerNote: null,
			invoiceSentAt: null,
			paidAt: null,
			dispatchedAt: null,
			trackingNumber: null,
			expiresAt: expires,
			createdAt: now,
			updatedAt: now
		})
		.run();

	db.insert(orderItems)
		.values({
			id: 'ori_pp_1',
			orderId: 'ord_pp_1',
			inventoryItemId: 'inv_pp_1',
			listingId: 'lst_pp_1',
			sku: 'COIN-9001',
			title: '1911 George V Gold Sovereign EF',
			price: 500,
			currency: 'GBP',
			primaryImageHash: null
		})
		.run();
}

describe('POST /api/webhooks/paypal', () => {
	const origEnv = {
		PAYPAL_CLIENT_ID: process.env.PAYPAL_CLIENT_ID,
		PAYPAL_CLIENT_SECRET: process.env.PAYPAL_CLIENT_SECRET,
		PAYPAL_WEBHOOK_ID: process.env.PAYPAL_WEBHOOK_ID,
		PAYPAL_ENVIRONMENT: process.env.PAYPAL_ENVIRONMENT
	};

	beforeEach(() => {
		resetDbForTesting();
		process.env.PAYPAL_CLIENT_ID = 'client_test_123';
		process.env.PAYPAL_CLIENT_SECRET = 'secret_test_456';
		process.env.PAYPAL_WEBHOOK_ID = 'WH-TEST-999';
		process.env.PAYPAL_ENVIRONMENT = 'sandbox';
	});

	afterEach(() => {
		vi.restoreAllMocks();
		for (const [k, v] of Object.entries(origEnv)) {
			if (v === undefined) delete process.env[k];
			else process.env[k] = v;
		}
	});

	it('returns 503 when PAYPAL_WEBHOOK_ID is not configured', async () => {
		delete process.env.PAYPAL_WEBHOOK_ID;

		const res = await paypalWebhookPost({
			request: new Request('https://shop.example.com/api/webhooks/paypal', {
				method: 'POST',
				headers: VALID_PAYPAL_HEADERS,
				body: JSON.stringify({ event_type: 'PAYMENT.CAPTURE.COMPLETED', resource: {} })
			}),
			getClientAddress: () => '198.51.100.10'
		} as any);

		expect(res.status).toBe(503);
	});

	it('returns 401 when PayPal signature headers are missing or verification fails', async () => {
		// Missing headers -> 401 without calling PayPal
		const missingRes = await paypalWebhookPost({
			request: new Request('https://shop.example.com/api/webhooks/paypal', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ event_type: 'PAYMENT.CAPTURE.COMPLETED', resource: {} })
			}),
			getClientAddress: () => '198.51.100.11'
		} as any);
		expect(missingRes.status).toBe(401);

		// PayPal returns FAILURE -> 401
		vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
			const url = String(input);
			if (url.includes('/v1/oauth2/token')) {
				return new Response(JSON.stringify({ access_token: 'tok_abc', expires_in: 3600 }), {
					status: 200
				});
			}
			if (url.includes('/v1/notifications/verify-webhook-signature')) {
				return new Response(JSON.stringify({ verification_status: 'FAILURE' }), { status: 200 });
			}
			throw new Error(`Unexpected fetch: ${url}`);
		});

		const badSigRes = await paypalWebhookPost({
			request: new Request('https://shop.example.com/api/webhooks/paypal', {
				method: 'POST',
				headers: VALID_PAYPAL_HEADERS,
				body: JSON.stringify({ event_type: 'PAYMENT.CAPTURE.COMPLETED', resource: {} })
			}),
			getClientAddress: () => '198.51.100.12'
		} as any);
		expect(badSigRes.status).toBe(401);
	});

	it('captures and finalizes a CHECKOUT.ORDER.APPROVED order if the browser dropped before confirm, and is idempotent', async () => {
		seedLockedPayPalOrder();

		vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
			const url = String(input);
			if (url.includes('/v1/oauth2/token')) {
				return new Response(JSON.stringify({ access_token: 'tok_abc', expires_in: 3600 }), {
					status: 200
				});
			}
			if (url.includes('/v1/notifications/verify-webhook-signature')) {
				return new Response(JSON.stringify({ verification_status: 'SUCCESS' }), { status: 200 });
			}
			if (url.includes('/v2/checkout/orders/PP-ORDER-777/capture')) {
				return new Response(
					JSON.stringify({
						id: 'PP-ORDER-777',
						status: 'COMPLETED',
						purchase_units: [
							{
								reference_id: 'ord_pp_1',
								custom_id: 'ORD-2026-0099',
								payments: {
									captures: [
										{
											id: 'CAP-APPROVED-888',
											status: 'COMPLETED',
											custom_id: 'ORD-2026-0099',
											amount: { currency_code: 'GBP', value: '509.50' }
										}
									]
								}
							}
						]
					}),
					{ status: 201 }
				);
			}
			throw new Error(`Unexpected fetch: ${url}`);
		});

		const eventPayload = {
			event_type: 'CHECKOUT.ORDER.APPROVED',
			resource: {
				id: 'PP-ORDER-777',
				purchase_units: [{ reference_id: 'ord_pp_1', custom_id: 'ORD-2026-0099' }]
			}
		};

		const res = await paypalWebhookPost({
			request: new Request('https://shop.example.com/api/webhooks/paypal', {
				method: 'POST',
				headers: VALID_PAYPAL_HEADERS,
				body: JSON.stringify(eventPayload)
			}),
			getClientAddress: () => '198.51.100.13'
		} as any);

		expect(res.status).toBe(200);
		const body = await res.json();
		expect(body).toEqual({
			received: true,
			status: 'captured_and_paid',
			orderNumber: 'ORD-2026-0099'
		});

		const db = getDb();
		const orderRow = db.select().from(orders).where(eq(orders.id, 'ord_pp_1')).get()!;
		expect(orderRow.status).toBe('PAID');
		expect(orderRow.paymentReference).toBe('paypal_CAP-APPROVED-888');
		expect(orderRow.expiresAt).toBeNull();

		const listingRow = db.select().from(listings).where(eq(listings.id, 'lst_pp_1')).get()!;
		expect(listingRow.status).toBe('SOLD');

		const customerRow = db.select().from(customers).where(eq(customers.id, 'cust_pp_1')).get()!;
		expect(customerRow.abandonedLocksCount).toBe(0);

		const events = db.select().from(syncEvents).all();
		expect(events.length).toBe(1);

		// Replay is idempotent and does not re-capture
		const replayRes = await paypalWebhookPost({
			request: new Request('https://shop.example.com/api/webhooks/paypal', {
				method: 'POST',
				headers: VALID_PAYPAL_HEADERS,
				body: JSON.stringify(eventPayload)
			}),
			getClientAddress: () => '198.51.100.13'
		} as any);
		expect(replayRes.status).toBe(200);
		expect(await replayRes.json()).toEqual({
			received: true,
			status: 'already_paid',
			orderNumber: 'ORD-2026-0099'
		});
	});

	it('reconciles PAYMENT.CAPTURE.COMPLETED and rejects mismatched totals', async () => {
		seedLockedPayPalOrder();

		vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
			const url = String(input);
			if (url.includes('/v1/oauth2/token')) {
				return new Response(JSON.stringify({ access_token: 'tok_abc', expires_in: 3600 }), {
					status: 200
				});
			}
			if (url.includes('/v1/notifications/verify-webhook-signature')) {
				return new Response(JSON.stringify({ verification_status: 'SUCCESS' }), { status: 200 });
			}
			throw new Error(`Unexpected fetch: ${url}`);
		});

		// Mismatched amount should NOT mark order PAID
		const mismatchRes = await paypalWebhookPost({
			request: new Request('https://shop.example.com/api/webhooks/paypal', {
				method: 'POST',
				headers: VALID_PAYPAL_HEADERS,
				body: JSON.stringify({
					event_type: 'PAYMENT.CAPTURE.COMPLETED',
					resource: {
						id: 'CAP-WRONG-1',
						custom_id: 'ORD-2026-0099',
						supplementary_data: { related_ids: { order_id: 'PP-ORDER-777' } },
						amount: { currency_code: 'GBP', value: '1.00' }
					}
				})
			}),
			getClientAddress: () => '198.51.100.14'
		} as any);
		expect(mismatchRes.status).toBe(200);
		expect((await mismatchRes.json()).status).toBe('amount_mismatch');
		expect(getDb().select().from(orders).where(eq(orders.id, 'ord_pp_1')).get()!.status).toBe(
			'CHECKOUT_LOCK'
		);

		// Matching capture reconciles order to PAID
		const okRes = await paypalWebhookPost({
			request: new Request('https://shop.example.com/api/webhooks/paypal', {
				method: 'POST',
				headers: VALID_PAYPAL_HEADERS,
				body: JSON.stringify({
					event_type: 'PAYMENT.CAPTURE.COMPLETED',
					resource: {
						id: 'CAP-RECON-999',
						custom_id: 'ORD-2026-0099',
						supplementary_data: { related_ids: { order_id: 'PP-ORDER-777' } },
						amount: { currency_code: 'GBP', value: '509.50' }
					}
				})
			}),
			getClientAddress: () => '198.51.100.14'
		} as any);
		expect(okRes.status).toBe(200);
		expect(await okRes.json()).toEqual({
			received: true,
			status: 'reconciled_paid',
			orderNumber: 'ORD-2026-0099'
		});

		const db = getDb();
		const orderRow = db.select().from(orders).where(eq(orders.id, 'ord_pp_1')).get()!;
		expect(orderRow.status).toBe('PAID');
		expect(orderRow.paymentReference).toBe('paypal_CAP-RECON-999');
		expect(db.select().from(listings).where(eq(listings.id, 'lst_pp_1')).get()!.status).toBe(
			'SOLD'
		);
	});

	it('acknowledges unrelated PayPal webhook event types cleanly', async () => {
		vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
			const url = String(input);
			if (url.includes('/v1/oauth2/token')) {
				return new Response(JSON.stringify({ access_token: 'tok_abc', expires_in: 3600 }), {
					status: 200
				});
			}
			if (url.includes('/v1/notifications/verify-webhook-signature')) {
				return new Response(JSON.stringify({ verification_status: 'SUCCESS' }), { status: 200 });
			}
			throw new Error(`Unexpected fetch: ${url}`);
		});

		const res = await paypalWebhookPost({
			request: new Request('https://shop.example.com/api/webhooks/paypal', {
				method: 'POST',
				headers: VALID_PAYPAL_HEADERS,
				body: JSON.stringify({
					event_type: 'CUSTOMER.DISPUTE.CREATED',
					resource: { dispute_id: 'PP-D-123' }
				})
			}),
			getClientAddress: () => '198.51.100.15'
		} as any);

		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({
			received: true,
			ignored: true,
			eventType: 'CUSTOMER.DISPUTE.CREATED'
		});
	});

	it('does not overwrite another buyer reservation on late PAYMENT.CAPTURE.COMPLETED for a CANCELLED order, and ignores non-COMPLETED capture status', async () => {
		seedLockedPayPalOrder();
		const db = getDb();
		// Order expired & was CANCELLED, while the listing is now RESERVED by another buyer
		db.update(orders).set({ status: 'CANCELLED' }).where(eq(orders.id, 'ord_pp_1')).run();
		db.update(listings).set({ status: 'RESERVED' }).where(eq(listings.id, 'lst_pp_1')).run();

		vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
			const url = String(input);
			if (url.includes('/v1/oauth2/token')) {
				return new Response(JSON.stringify({ access_token: 'tok_abc', expires_in: 3600 }), {
					status: 200
				});
			}
			if (url.includes('/v1/notifications/verify-webhook-signature')) {
				return new Response(JSON.stringify({ verification_status: 'SUCCESS' }), { status: 200 });
			}
			throw new Error(`Unexpected fetch: ${url}`);
		});

		// Non-COMPLETED status is ignored safely
		const pendingRes = await paypalWebhookPost({
			request: new Request('https://shop.example.com/api/webhooks/paypal', {
				method: 'POST',
				headers: VALID_PAYPAL_HEADERS,
				body: JSON.stringify({
					event_type: 'PAYMENT.CAPTURE.COMPLETED',
					resource: {
						id: 'CAP-PENDING-1',
						status: 'PENDING',
						custom_id: 'ORD-2026-0099',
						amount: { currency_code: 'GBP', value: '509.50' }
					}
				})
			}),
			getClientAddress: () => '198.51.100.16'
		} as any);
		expect(pendingRes.status).toBe(200);
		expect(await pendingRes.json()).toEqual({
			received: true,
			status: 'capture_not_completed'
		});

		// Completed capture on CANCELLED order with RESERVED listing logs conflict instead of stealing reservation
		const conflictRes = await paypalWebhookPost({
			request: new Request('https://shop.example.com/api/webhooks/paypal', {
				method: 'POST',
				headers: VALID_PAYPAL_HEADERS,
				body: JSON.stringify({
					event_type: 'PAYMENT.CAPTURE.COMPLETED',
					resource: {
						id: 'CAP-LATE-2',
						status: 'COMPLETED',
						custom_id: 'ORD-2026-0099',
						amount: { currency_code: 'GBP', value: '509.50' }
					}
				})
			}),
			getClientAddress: () => '198.51.100.16'
		} as any);
		expect(conflictRes.status).toBe(200);
		expect(await conflictRes.json()).toEqual({
			received: true,
			status: 'conflict_logged'
		});
		expect(db.select().from(orders).where(eq(orders.id, 'ord_pp_1')).get()!.status).toBe(
			'CANCELLED'
		);
		expect(db.select().from(listings).where(eq(listings.id, 'lst_pp_1')).get()!.status).toBe(
			'RESERVED'
		);
	});
});
