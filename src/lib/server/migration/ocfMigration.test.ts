// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it } from 'vitest';
import { getDb, resetDbForTesting } from '$lib/server/db';
import { customers, listings, orders } from '$lib/server/db/schema';
import { POST as inquiriesPost } from '../../../routes/api/inquiries/+server';
import {
	buildFromSoldItems,
	buildOcfItemTitle,
	isSupportedOcfPayload
} from './ocfNormalizer';
import { importOcfPayload } from './ocfImporter';

describe('OCF Migration Normalizer, Importer & Inquiry Auth Guards', () => {
	beforeEach(() => {
		resetDbForTesting();
	});

	it('validates supported OCF payloads and rejects invalid inputs', () => {
		expect(isSupportedOcfPayload(null)).toBe(false);
		expect(isSupportedOcfPayload([])).toBe(false);
		expect(isSupportedOcfPayload({ format: 'unknown_v99' })).toBe(false);
		expect(isSupportedOcfPayload({ format: 'omnix_common_v1' })).toBe(true);
		expect(isSupportedOcfPayload({ format: 'omnix_catalog_v1' })).toBe(true);
		expect(isSupportedOcfPayload({ customers: [] })).toBe(true);
	});

	it('reconstructs customers and orders from SOLD catalog items', () => {
		const now = '2026-11-21T00:00:00.000Z';
		const result = buildFromSoldItems(
			[
				{
					sku: 'COIN-101',
					country: 'Great Britain',
					denomination: '1 Crown',
					year: 1935,
					status: 'SOLD',
					sold_price: 45,
					sold_to: 'Arthur Pendelton',
					custom_attributes: {
						order_id: '501',
						email: 'arthur@example.co.uk'
					}
				},
				{
					sku: 'COIN-102',
					title: 'Active Coin',
					status: 'ACTIVE',
					sell_price: 20
				}
			],
			now
		);

		expect(result.customers).toHaveLength(1);
		expect(result.customers[0].email).toBe('arthur@example.co.uk');
		expect(result.orders).toHaveLength(1);
		expect(result.orders[0].orderNumber).toBe('ORD-501');
		expect(result.orders[0].items?.[0].title).toBe('Great Britain 1 Crown 1935');
		expect(buildOcfItemTitle({ sku: 'X-1' })).toBe('Item X-1');
	});

	it('imports OCF payload transactionally via importOcfPayload', () => {
		const db = getDb();
		const summary = importOcfPayload(db, {
			format: 'omnix_common_v1',
			customers: [
				{
					email: 'collector@example.com',
					name: 'Collector One',
					addresses: [{ line1: '1 High St', city: 'Bath', postcode: 'BA1 1AA' }]
				}
			],
			orders: [
				{
					orderNumber: 'ORD-IMP-1',
					customerEmail: 'collector@example.com',
					customerName: 'Collector One',
					status: 'PAID',
					items: [{ sku: 'SKU-1', title: '1902 Sovereign', price: 450 }]
				}
			]
		});

		expect(summary.importedCustomers).toBe(1);
		expect(summary.importedOrders).toBe(1);
		expect(summary.importedItems).toBe(1);
		expect(db.select().from(customers).all()).toHaveLength(1);
		expect(db.select().from(orders).all()).toHaveLength(1);
	});

	it('enforces emailVerified and 3-active-hold limit in /api/inquiries when locals.customer is present', async () => {
		const db = getDb();
		const now = new Date().toISOString();

		for (let i = 1; i <= 4; i++) {
			db.insert(listings)
				.values({
					id: `lst_hold_${i}`,
					inventoryItemId: `inv_hold_${i}`,
					slug: `coin-hold-${i}`,
					status: 'ACTIVE',
					targetChannel: 'showcase',
					askingPrice: 20,
					currency: 'GBP',
					pricingJson: JSON.stringify({ askingPrice: 20, currency: 'GBP' }),
					itemJson: JSON.stringify({ title: `Coin ${i}` }),
					createdAt: now,
					updatedAt: now
				})
				.run();
		}

		// Unverified customer is rejected with 403
		const unverifiedRes = await inquiriesPost({
			request: new Request('http://localhost/api/inquiries', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					inventoryItemId: 'inv_hold_1',
					inquiryType: 'QUESTION',
					message: 'Hello?',
					termsAccepted: true
				})
			}),
			locals: {
				customer: {
					id: 'cust_unverified',
					email: 'unverified@example.com',
					name: 'Unverified',
					phone: null,
					emailVerified: false,
					status: 'ACTIVE',
					invoiceRequested: false,
					invoiceRequestedAt: null,
					invoiceApproved: false,
					createdAt: now,
					updatedAt: now
				}
			}
		} as any);
		expect(unverifiedRes.status).toBe(403);

		// Verified & invoice-approved customer can place 3 holds, 4th is blocked with 429
		const verifiedCustomer = {
			id: 'cust_verified_limit',
			email: 'limit@example.com',
			name: 'Limit Tester',
			phone: null,
			emailVerified: true,
			status: 'ACTIVE' as const,
			invoiceRequested: false,
			invoiceRequestedAt: null,
			invoiceApproved: true,
			createdAt: now,
			updatedAt: now
		};

		for (let i = 1; i <= 3; i++) {
			const res = await inquiriesPost({
				request: new Request('http://localhost/api/inquiries', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						inventoryItemId: `inv_hold_${i}`,
						inquiryType: 'PURCHASE',
						postalAddress: '1 High St, London, UK',
						paymentMethod: 'BACS',
						termsAccepted: true
					})
				}),
				locals: { customer: verifiedCustomer }
			} as any);
			expect(res.status).toBe(201);
		}

		const fourthRes = await inquiriesPost({
			request: new Request('http://localhost/api/inquiries', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					inventoryItemId: 'inv_hold_4',
					inquiryType: 'PURCHASE',
					postalAddress: '1 High St, London, UK',
					paymentMethod: 'BACS',
					termsAccepted: true
				})
			}),
			locals: { customer: verifiedCustomer }
		} as any);
		expect(fourthRes.status).toBe(429);
	});
});
