// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { getConfiguredApiKey } from '$lib/server/auth/apiAuth';
import { getDb, resetDbForTesting } from '$lib/server/db';
import { customerAddresses, customers, listings, orderItems, orders } from '$lib/server/db/schema';
import { GET as ordersGet, PATCH as ordersPatch, POST as ordersPost } from './orders/+server';
import { GET as customersGet } from './customers/+server';
import { GET as storefrontGet, PUT as storefrontPut } from './storefront/+server';

describe('Admin API v1 Orders & Customers Atomicity and Joins', () => {
	beforeEach(() => {
		resetDbForTesting();
	});

	it('PATCH /api/v1/orders rolls back listing SOLD status when order update hits duplicate paymentReference (409)', async () => {
		const db = getDb();
		const now = new Date().toISOString();
		const token = getConfiguredApiKey();

		db.insert(listings)
			.values({
				id: 'lst_adm_2',
				inventoryItemId: 'inv_adm_2',
				slug: 'adm-coin-2',
				status: 'RESERVED',
				targetChannel: 'showcase',
				askingPrice: 75,
				currency: 'GBP',
				pricingJson: JSON.stringify({ askingPrice: 75, currency: 'GBP' }),
				itemJson: JSON.stringify({ title: 'Admin Test Coin 2' }),
				createdAt: now,
				updatedAt: now
			})
			.run();

		db.insert(orders)
			.values([
				{
					id: 'ord_adm_1',
					orderNumber: 'ORD-ADM-1',
					customerId: 'cust_1',
					customerEmail: 'a@example.com',
					customerName: 'Alice',
					status: 'PAID',
					paymentMethod: 'PAYPAL',
					paymentReference: 'PAY-DUP-REF',
					subtotalAmount: 50,
					shippingOptionId: 'uk_1st',
					shippingLabel: 'Royal Mail 1st Class',
					shippingAmount: 1.25,
					totalAmount: 51.25,
					currency: 'GBP',
					shippingAddressJson: '{}',
					createdAt: now,
					updatedAt: now
				},
				{
					id: 'ord_adm_2',
					orderNumber: 'ORD-ADM-2',
					customerId: 'cust_2',
					customerEmail: 'b@example.com',
					customerName: 'Bob',
					status: 'AWAITING_PAYMENT',
					paymentMethod: 'INVOICE',
					paymentReference: null,
					subtotalAmount: 75,
					shippingOptionId: 'uk_1st',
					shippingLabel: 'Royal Mail 1st Class',
					shippingAmount: 1.25,
					totalAmount: 76.25,
					currency: 'GBP',
					shippingAddressJson: '{}',
					createdAt: now,
					updatedAt: now
				}
			])
			.run();

		db.insert(orderItems)
			.values({
				id: 'ori_adm_2',
				orderId: 'ord_adm_2',
				inventoryItemId: 'inv_adm_2',
				listingId: 'lst_adm_2',
				title: 'Admin Test Coin 2',
				price: 75,
				currency: 'GBP'
			})
			.run();

		const res = await ordersPatch({
			request: new Request('http://localhost/api/v1/orders', {
				method: 'PATCH',
				headers: {
					Authorization: `Bearer ${token}`,
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({
					orderId: 'ord_adm_2',
					status: 'PAID',
					paymentReference: 'PAY-DUP-REF'
				})
			})
		} as any);

		expect(res.status).toBe(409);

		// Listing MUST remain RESERVED, not mutated to SOLD
		const listingAfter = db.select().from(listings).where(eq(listings.id, 'lst_adm_2')).get();
		expect(listingAfter?.status).toBe('RESERVED');

		const orderAfter = db.select().from(orders).where(eq(orders.id, 'ord_adm_2')).get();
		expect(orderAfter?.status).toBe('AWAITING_PAYMENT');
	});

	it('POST /api/v1/orders rolls back entire batch if a later order fails a DB constraint', async () => {
		const db = getDb();
		const token = getConfiguredApiKey();

		await expect(
			ordersPost({
				request: new Request('http://localhost/api/v1/orders', {
					method: 'POST',
					headers: {
						Authorization: `Bearer ${token}`,
						'Content-Type': 'application/json'
					},
					body: JSON.stringify({
						orders: [
							{
								id: 'ord_batch_ok',
								orderNumber: 'ORD-BATCH-1',
								customerId: 'cust_1',
								customerEmail: 'a@example.com',
								customerName: 'Alice',
								paymentReference: 'REF-COLLIDE',
								items: [{ id: 'ori_b1', inventoryItemId: 'inv_b1', title: 'Coin 1', price: 10 }]
							},
							{
								id: 'ord_batch_fail',
								orderNumber: 'ORD-BATCH-2',
								customerId: 'cust_2',
								customerEmail: 'b@example.com',
								customerName: 'Bob',
								paymentReference: 'REF-COLLIDE'
							}
						]
					})
				})
			} as any)
		).rejects.toThrow();

		expect(db.select().from(orders).all()).toHaveLength(0);
		expect(db.select().from(orderItems).all()).toHaveLength(0);
	});

	it('GET /api/v1/orders and GET /api/v1/customers group related records accurately via Map', async () => {
		const db = getDb();
		const now = new Date().toISOString();
		const token = getConfiguredApiKey();

		db.insert(customers)
			.values([
				{
					id: 'c_map_1',
					email: 'alpha@example.com',
					passwordHash: 'h1',
					name: 'Alpha',
					createdAt: now,
					updatedAt: now
				},
				{
					id: 'c_map_2',
					email: 'beta@example.com',
					passwordHash: 'h2',
					name: 'Beta',
					createdAt: now,
					updatedAt: now
				}
			])
			.run();

		db.insert(customerAddresses)
			.values({
				id: 'adr_map_1',
				customerId: 'c_map_1',
				recipientName: 'Alpha',
				line1: '1 Main St',
				city: 'London',
				postcode: 'SW1A 1AA',
				createdAt: now,
				updatedAt: now
			})
			.run();

		db.insert(orders)
			.values({
				id: 'ord_map_1',
				orderNumber: 'ORD-MAP-1',
				customerId: 'c_map_1',
				customerEmail: 'alpha@example.com',
				customerName: 'Alpha',
				status: 'PAID',
				paymentMethod: 'PAYPAL',
				subtotalAmount: 20,
				shippingOptionId: 'uk_1st',
				shippingLabel: 'Royal Mail',
				shippingAmount: 1.25,
				totalAmount: 21.25,
				currency: 'GBP',
				shippingAddressJson: JSON.stringify({ city: 'London' }),
				createdAt: now,
				updatedAt: now
			})
			.run();

		db.insert(orderItems)
			.values({
				id: 'ori_map_1',
				orderId: 'ord_map_1',
				inventoryItemId: 'inv_map_1',
				title: 'Map Coin',
				price: 20,
				currency: 'GBP'
			})
			.run();

		const ordRes = await ordersGet({
			request: new Request('http://localhost/api/v1/orders', {
				headers: { Authorization: `Bearer ${token}` }
			})
		} as any);
		expect(ordRes.status).toBe(200);
		const ordJson = await ordRes.json();
		expect(ordJson.orders).toHaveLength(1);
		expect(ordJson.orders[0].items).toHaveLength(1);
		expect(ordJson.orders[0].shippingAddress).toEqual({ city: 'London' });

		const custRes = await customersGet({
			request: new Request('http://localhost/api/v1/customers', {
				headers: { Authorization: `Bearer ${token}` }
			})
		} as any);
		expect(custRes.status).toBe(200);
		const custJson = await custRes.json();
		expect(custJson.customers).toHaveLength(2);
		expect(custJson.customers[0].addresses).toHaveLength(1);
		expect(custJson.customers[0].paidOrderCount).toBe(1);
		expect(custJson.customers[0].totalSpent).toBe(21.25);
		expect(custJson.customers[1].addresses).toHaveLength(0);
		expect(custJson.customers[1].orderCount).toBe(0);
	});

	it('PUT/GET /api/v1/storefront persists announcement banner and sanitizes unsafe linkUrl/expiresAt', async () => {
		const token = getConfiguredApiKey();

		const putRes = await storefrontPut({
			request: new Request('http://localhost/api/v1/storefront', {
				method: 'PUT',
				headers: {
					Authorization: `Bearer ${token}`,
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({
					announcement: {
						enabled: true,
						message: '10% off Victorian Silver this weekend!',
						style: 'PROMO',
						linkLabel: 'See Terms',
						linkUrl: '/terms',
						expiresAt: '2026-12-31'
					}
				})
			})
		} as any);
		expect(putRes.status).toBe(200);
		const putJson = await putRes.json();
		expect(putJson.announcement).toEqual({
			enabled: true,
			message: '10% off Victorian Silver this weekend!',
			style: 'PROMO',
			linkLabel: 'See Terms',
			linkUrl: '/terms',
			expiresAt: '2026-12-31'
		});

		const unsafePutRes = await storefrontPut({
			request: new Request('http://localhost/api/v1/storefront', {
				method: 'PUT',
				headers: {
					Authorization: `Bearer ${token}`,
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({
					announcement: {
						enabled: true,
						message: 'Holiday notice',
						style: 'INVALID_STYLE',
						linkLabel: 'Click',
						linkUrl: 'javascript:alert(1)',
						expiresAt: 'not-a-date'
					}
				})
			})
		} as any);
		expect(unsafePutRes.status).toBe(200);

		const getRes = await storefrontGet({
			request: new Request('http://localhost/api/v1/storefront', {
				headers: { Authorization: `Bearer ${token}` }
			})
		} as any);
		expect(getRes.status).toBe(200);
		const getJson = await getRes.json();
		expect(getJson.announcement).toEqual({
			enabled: true,
			message: 'Holiday notice',
			style: 'INFO',
			linkLabel: 'Click',
			linkUrl: null,
			expiresAt: null
		});

		// Reject backslash open-redirect, protocol-relative URLs, and impossible calendar dates
		const edgePutRes = await storefrontPut({
			request: new Request('http://localhost/api/v1/storefront', {
				method: 'PUT',
				headers: {
					Authorization: `Bearer ${token}`,
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({
					announcement: {
						enabled: true,
						message: 'Edge test',
						style: 'NOTICE',
						linkUrl: '/\\evil.com',
						expiresAt: '2026-02-31'
					}
				})
			})
		} as any);
		expect(edgePutRes.status).toBe(200);
		const edgeJson = await edgePutRes.json();
		expect(edgeJson.announcement).toEqual({
			enabled: true,
			message: 'Edge test',
			style: 'NOTICE',
			linkLabel: null,
			linkUrl: null,
			expiresAt: null
		});

		// Omitting announcement preserves existing value
		const partialPutRes = await storefrontPut({
			request: new Request('http://localhost/api/v1/storefront', {
				method: 'PUT',
				headers: {
					Authorization: `Bearer ${token}`,
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({
					branding: { tagline: 'Updated tagline' }
				})
			})
		} as any);
		expect(partialPutRes.status).toBe(200);
		const partialJson = await partialPutRes.json();
		expect(partialJson.announcement?.message).toBe('Edge test');

		// Explicit null clears announcement
		const clearPutRes = await storefrontPut({
			request: new Request('http://localhost/api/v1/storefront', {
				method: 'PUT',
				headers: {
					Authorization: `Bearer ${token}`,
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({ announcement: null })
			})
		} as any);
		expect(clearPutRes.status).toBe(200);
		const clearJson = await clearPutRes.json();
		expect(clearJson.announcement).toBeNull();
	});

	it('redacts secrets and sets Cache-Control: no-store on /api/v1/storefront and /api/v1/customers', async () => {
		const token = getConfiguredApiKey();

		const putRes = await storefrontPut({
			request: new Request('http://localhost/api/v1/storefront', {
				method: 'PUT',
				headers: {
					Authorization: `Bearer ${token}`,
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({
					paymentMethods: {
						enablePaypal: true,
						paypalClientId: 'pp_pub_id',
						paypalClientSecret: 'pp_top_secret',
						stripeSecretKey: 'sk_live_top_secret'
					},
					smtpConfig: {
						host: 'smtp.example.com',
						port: 465,
						secure: true,
						user: 'shop@example.com',
						pass: 'smtp_top_secret'
					}
				})
			})
		} as any);
		expect(putRes.status).toBe(200);
		expect(putRes.headers.get('Cache-Control')).toBe('no-store');
		const putJson = await putRes.json();
		expect(putJson.paymentMethods.paypalClientSecret).toBeUndefined();
		expect(putJson.paymentMethods.stripeSecretKey).toBeUndefined();
		expect(putJson.paymentMethods.hasPaypalClientSecret).toBe(true);
		expect(putJson.paymentMethods.hasStripeSecretKey).toBe(true);
		expect(putJson.smtpConfig.pass).toBeUndefined();
		expect(putJson.smtpConfig.hasPassword).toBe(true);

		// Partial PUT omitting secret fields must preserve existing stored secrets
		const partialRes = await storefrontPut({
			request: new Request('http://localhost/api/v1/storefront', {
				method: 'PUT',
				headers: {
					Authorization: `Bearer ${token}`,
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({
					paymentMethods: { enablePaypal: true, paypalClientId: 'pp_pub_id_2' },
					smtpConfig: { host: 'smtp2.example.com' }
				})
			})
		} as any);
		expect(partialRes.status).toBe(200);
		const partialJson = await partialRes.json();
		expect(partialJson.paymentMethods.hasPaypalClientSecret).toBe(true);
		expect(partialJson.paymentMethods.hasStripeSecretKey).toBe(true);
		expect(partialJson.smtpConfig.hasPassword).toBe(true);

		const getRes = await storefrontGet({
			request: new Request('http://localhost/api/v1/storefront', {
				headers: { Authorization: `Bearer ${token}` }
			})
		} as any);
		expect(getRes.status).toBe(200);
		expect(getRes.headers.get('Cache-Control')).toBe('no-store');
		const getJson = await getRes.json();
		expect(getJson.paymentMethods.paypalClientSecret).toBeUndefined();
		expect(getJson.paymentMethods.stripeSecretKey).toBeUndefined();
		expect(getJson.smtpConfig.pass).toBeUndefined();

		// Echoing redacted GET response (with has* flags and null secrets) back to PUT must not crash or lose secrets
		const echoRes = await storefrontPut({
			request: new Request('http://localhost/api/v1/storefront', {
				method: 'PUT',
				headers: {
					Authorization: `Bearer ${token}`,
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({
					paymentMethods: {
						...getJson.paymentMethods,
						paypalClientSecret: null,
						stripeSecretKey: 12345
					},
					smtpConfig: {
						...getJson.smtpConfig,
						pass: null
					}
				})
			})
		} as any);
		expect(echoRes.status).toBe(200);
		const echoJson = await echoRes.json();
		expect(echoJson.paymentMethods.hasPaypalClientSecret).toBe(true);
		expect(echoJson.paymentMethods.hasStripeSecretKey).toBe(true);
		expect(echoJson.smtpConfig.hasPassword).toBe(true);
	});
});
