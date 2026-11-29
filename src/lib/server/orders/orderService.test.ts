// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { getDb, resetDbForTesting } from '$lib/server/db';
import { customers, listings, orderItems, orders, syncEvents } from '$lib/server/db/schema';
import { hashPassword, toSafeCustomer } from '$lib/server/auth/customerAuth';
import { POST as checkoutPost } from '../../../routes/api/checkout/+server';
import { POST as inquiriesPost } from '../../../routes/api/inquiries/+server';
import { createOrderAtomically, OrderConflictError } from './orderService';

function seedListing(id: string, invId: string, price: number, status: 'ACTIVE' | 'RESERVED' | 'SOLD' = 'ACTIVE') {
	const db = getDb();
	const now = new Date().toISOString();
	db.insert(listings)
		.values({
			id,
			inventoryItemId: invId,
			slug: `slug-${id}`,
			sku: `SKU-${id}`,
			status,
			targetChannel: 'showcase',
			askingPrice: price,
			currency: 'GBP',
			pricingJson: JSON.stringify({ askingPrice: price, currency: 'GBP' }),
			itemJson: JSON.stringify({
				title: `Test Coin ${id}`,
				categoryCode: 'COINS',
				countryCode: 'GB',
				countryName: 'Great Britain'
			}),
			createdAt: now,
			updatedAt: now
		})
		.run();
}

describe('OrderService & Atomic Purchase Hold Regression Tests', () => {
	beforeEach(() => {
		resetDbForTesting();
	});

	it('rolls back all reservations and sync events if a bundle purchase in /api/inquiries hits a non-ACTIVE item', async () => {
		const db = getDb();
		seedListing('lst_atom_1', 'inv_atom_1', 25, 'ACTIVE');
		seedListing('lst_atom_2', 'inv_atom_2', 30, 'RESERVED');

		const res = await inquiriesPost({
			request: new Request('http://localhost/api/inquiries', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					inventoryItemId: 'inv_atom_1',
					inquiryType: 'PURCHASE',
					senderName: 'Atomic Tester',
					senderEmail: 'atomic@example.co.uk',
					postalAddress: '10 High St, London, UK',
					paymentMethod: 'BACS',
					shippingZone: 'uk_1st',
					bundleItems: [
						{ inventoryItemId: 'inv_atom_1' },
						{ inventoryItemId: 'inv_atom_2' }
					],
					termsAccepted: true
				})
			})
		} as any);

		expect(res.status).toBe(409);

		// First item must remain ACTIVE, with zero orders, orderItems, or syncEvents
		const first = db.select().from(listings).where(eq(listings.id, 'lst_atom_1')).get();
		expect(first?.status).toBe('ACTIVE');
		expect(db.select().from(orders).all()).toHaveLength(0);
		expect(db.select().from(orderItems).all()).toHaveLength(0);
		expect(db.select().from(syncEvents).all()).toHaveLength(0);
	});

	it('rolls back listing reservation and sync events atomically when order creation fails inside createOrderAtomically', async () => {
		const db = getDb();
		seedListing('lst_tx_1', 'inv_tx_1', 50, 'ACTIVE');

		// Pre-insert an order with a colliding orderNumber to force a UNIQUE constraint failure inside the transaction
		const now = new Date().toISOString();
		db.insert(orders)
			.values({
				id: 'ord_existing',
				orderNumber: 'ORD-COLLIDE-1',
				customerId: 'cust_1',
				customerEmail: 'existing@example.com',
				customerName: 'Existing',
				status: 'AWAITING_PAYMENT',
				paymentMethod: 'INVOICE',
				subtotalAmount: 10,
				shippingOptionId: 'uk_1st',
				shippingLabel: 'Royal Mail 1st Class (UK only)',
				shippingAmount: 1.25,
				totalAmount: 11.25,
				currency: 'GBP',
				shippingAddressJson: '{}',
				createdAt: now,
				updatedAt: now
			})
			.run();

		await expect(
			createOrderAtomically(db, {
				orderId: 'ord_new_fail',
				orderNumber: 'ORD-COLLIDE-1',
				customerId: 'cust_2',
				customerEmail: 'buyer@example.com',
				customerName: 'Buyer',
				orderStatus: 'AWAITING_PAYMENT',
				paymentMethod: 'INVOICE',
				resolvedListings: [
					{
						listingId: 'lst_tx_1',
						inventoryItemId: 'inv_tx_1',
						sku: 'SKU-lst_tx_1',
						title: 'Test Coin lst_tx_1',
						price: 50,
						currency: 'GBP',
						primaryImageHash: null
					}
				],
				subtotalAmount: 50,
				shippingOptionId: 'uk_1st',
				shippingLabel: 'Royal Mail 1st Class (UK only)',
				shippingAmount: 1.25,
				taxAmount: 0,
				taxLabel: 'Exempt',
				totalAmount: 51.25,
				currency: 'GBP',
				shippingAddressJson: '{}',
				customerNote: null,
				invoiceSentAt: now,
				expiresAt: now,
				nowIso: now,
				skipListingReservation: false,
				syncEvent: {
					eventId: 'evt_should_rollback',
					type: 'ITEM_RESERVED',
					inventoryItemId: 'inv_tx_1',
					externalListingId: null,
					payloadJson: JSON.stringify({ inquiryDetails: { senderName: 'Buyer' } })
				}
			})
		).rejects.toThrow();

		// Listing must still be ACTIVE and syncEvent must not be persisted
		const lst = db.select().from(listings).where(eq(listings.id, 'lst_tx_1')).get();
		expect(lst?.status).toBe('ACTIVE');
		expect(db.select().from(syncEvents).all()).toHaveLength(0);
	});

	it('throws OrderConflictError if a listing is no longer ACTIVE inside the transaction', async () => {
		const db = getDb();
		seedListing('lst_conflict_1', 'inv_conflict_1', 40, 'SOLD');
		const now = new Date().toISOString();

		await expect(
			createOrderAtomically(db, {
				orderId: 'ord_conflict',
				orderNumber: 'ORD-CONFLICT-1',
				customerId: 'cust_1',
				customerEmail: 'buyer@example.com',
				customerName: 'Buyer',
				orderStatus: 'CHECKOUT_LOCK',
				paymentMethod: 'PAYPAL',
				resolvedListings: [
					{
						listingId: 'lst_conflict_1',
						inventoryItemId: 'inv_conflict_1',
						sku: 'SKU-lst_conflict_1',
						title: 'Test Coin',
						price: 40,
						currency: 'GBP',
						primaryImageHash: null
					}
				],
				subtotalAmount: 40,
				shippingOptionId: 'uk_1st',
				shippingLabel: 'Royal Mail 1st Class (UK only)',
				shippingAmount: 1.25,
				taxAmount: 0,
				taxLabel: 'Exempt',
				totalAmount: 41.25,
				currency: 'GBP',
				shippingAddressJson: '{}',
				customerNote: null,
				invoiceSentAt: null,
				expiresAt: now,
				nowIso: now,
				skipListingReservation: false
			})
		).rejects.toThrow(OrderConflictError);
	});

	it('preserves existing CHECKOUT_LOCK when a subsequent checkout fails validation, and replaces it atomically on valid retry', async () => {
		const db = getDb();
		const now = new Date().toISOString();
		seedListing('lst_retry_1', 'inv_retry_1', 35, 'ACTIVE');
		db.insert(customers)
			.values({
				id: 'cust_retry_1',
				email: 'retry@example.com',
				passwordHash: hashPassword('StrongPass123!'),
				name: 'Retry Buyer',
				emailVerified: true,
				status: 'ACTIVE',
				invoiceApproved: false,
				createdAt: now,
				updatedAt: now
			})
			.run();
		const customer = toSafeCustomer(
			db.select().from(customers).where(eq(customers.id, 'cust_retry_1')).get()!
		);

		// 1. Create initial CHECKOUT_LOCK
		const firstRes = await checkoutPost({
			request: new Request('http://localhost/api/checkout', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					inventoryItemIds: ['inv_retry_1'],
					newAddress: {
						recipientName: 'Retry Buyer',
						line1: '1 High St',
						city: 'London',
						postcode: 'SW1A 1AA',
						countryCode: 'GB',
						countryName: 'United Kingdom'
					},
					shippingOptionId: 'uk_1st',
					paymentMethod: 'PAYPAL',
					termsAccepted: true
				})
			}),
			locals: { customer }
		} as any);
		expect(firstRes.status).toBe(201);
		const firstOrder = (await firstRes.json()).order;

		// 2. Subsequent invalid checkout (invalid shipping option for US) must NOT cancel firstOrder
		const badRes = await checkoutPost({
			request: new Request('http://localhost/api/checkout', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					inventoryItemIds: ['inv_retry_1'],
					newAddress: {
						recipientName: 'Retry Buyer',
						line1: '350 5th Ave',
						city: 'New York',
						postcode: '10118',
						countryCode: 'US',
						countryName: 'United States'
					},
					shippingOptionId: 'uk_1st',
					paymentMethod: 'PAYPAL',
					termsAccepted: true
				})
			}),
			locals: { customer }
		} as any);
		expect(badRes.status).toBe(400);
		expect(db.select().from(orders).where(eq(orders.id, firstOrder.id)).get()?.status).toBe('CHECKOUT_LOCK');
		expect(db.select().from(listings).where(eq(listings.id, 'lst_retry_1')).get()?.status).toBe('RESERVED');

		// 3. Valid retry with same item atomically cancels firstOrder and creates a new CHECKOUT_LOCK
		const retryRes = await checkoutPost({
			request: new Request('http://localhost/api/checkout', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					inventoryItemIds: ['inv_retry_1'],
					newAddress: {
						recipientName: 'Retry Buyer',
						line1: '1 High St',
						city: 'London',
						postcode: 'SW1A 1AA',
						countryCode: 'GB',
						countryName: 'United Kingdom'
					},
					shippingOptionId: 'uk_signed',
					paymentMethod: 'PAYPAL',
					termsAccepted: true
				})
			}),
			locals: { customer }
		} as any);
		expect(retryRes.status).toBe(201);
		const secondOrder = (await retryRes.json()).order;
		expect(secondOrder.orderNumber).not.toBe(firstOrder.orderNumber);
		expect(db.select().from(orders).where(eq(orders.id, firstOrder.id)).get()?.status).toBe('CANCELLED');
		expect(db.select().from(orders).where(eq(orders.id, secondOrder.id)).get()?.status).toBe('CHECKOUT_LOCK');
		expect(db.select().from(listings).where(eq(listings.id, 'lst_retry_1')).get()?.status).toBe('RESERVED');
	});
});
