import { describe, it, expect, beforeEach } from 'vitest';
import { getDb, resetDbForTesting } from '$lib/server/db';
import { customers, customerSessions, listings, orders, syncEvents } from '$lib/server/db/schema';
import { getConfiguredApiKey } from '$lib/server/auth/apiAuth';
import { recordEmailErrorForTesting } from '$lib/server/email';
import {
	clearCollectorPresence,
	clearMetricsForTesting,
	getStorefrontHealthMetrics,
	recordCollectorPresence,
	recordZeroResultSearch
} from '$lib/server/metrics';
import { ImageStore } from '$lib/server/storage/ImageStore';
import { GET as healthGet } from '../../routes/api/v1/health/+server';

describe('Storefront Health & Dealer Metrics (/api/v1/health)', () => {
	beforeEach(() => {
		resetDbForTesting();
		ImageStore.clearMemoryForTesting();
		clearMetricsForTesting();
		recordEmailErrorForTesting(null);
	});

	it('returns baseline metrics for a fresh storefront', () => {
		const metrics = getStorefrontHealthMetrics();

		expect(metrics.actionQueue).toEqual({
			ordersReadyToDispatch: 0,
			ordersAwaitingPayment: 0,
			unreadInquiries: 0,
			unacknowledgedEvents: 0,
			pendingInvoiceRequests: 0,
			totalActionRequired: 0
		});
		expect(metrics.shopFloor).toEqual({
			activeCheckoutLocks: 0,
			activeCollectorSessions: 0,
			verifiedCollectors: 0,
			soldLast30Days: 0,
			soldOrdersLast30Days: 0,
			soldItemsLast30Days: 0,
			soldRevenueLast30Days: 0,
			abandonedCheckoutLocks: 0
		});
		expect(metrics.catalog.activeCount).toBe(0);
		expect(metrics.catalog.activeCatalogValue).toBe(0);
		expect(metrics.catalog.listingsMissingImages).toBe(0);
		expect(metrics.integrity.overallStatus).toBe('ok');
		expect(metrics.topZeroSearches).toEqual([]);
	});

	it('computes action queue, shop floor locks, catalog value, and missing image integrity', async () => {
		const db = getDb();
		const now = new Date();
		const nowIso = now.toISOString();
		const futureIso = new Date(now.getTime() + 15 * 60 * 1000).toISOString();

		// 1. Store one valid image
		const storedImg = ImageStore.storeImage(
			new TextEncoder().encode('coin image bytes'),
			'image/jpeg'
		);

		// 2. Insert 2 ACTIVE listings (one with valid image, one missing image) and 1 SOLD listing
		db.insert(listings)
			.values([
				{
					id: 'lst_1',
					inventoryItemId: 'inv_1',
					slug: 'gb-1902-sovereign',
					status: 'ACTIVE',
					targetChannel: 'showcase',
					askingPrice: 450.5,
					currency: 'GBP',
					pricingJson: JSON.stringify({ askingPrice: 450.5, currency: 'GBP' }),
					itemJson: JSON.stringify({
						title: '1902 Sovereign',
						imageHashes: [{ hash: storedImg.sha256Hash }]
					}),
					createdAt: nowIso,
					updatedAt: nowIso
				},
				{
					id: 'lst_2',
					inventoryItemId: 'inv_2',
					slug: 'gb-1887-crown',
					status: 'ACTIVE',
					targetChannel: 'showcase',
					askingPrice: 120.0,
					currency: 'GBP',
					pricingJson: JSON.stringify({ askingPrice: 120.0, currency: 'GBP' }),
					itemJson: JSON.stringify({
						title: '1887 Crown (No image uploaded yet)',
						imageHashes: []
					}),
					createdAt: nowIso,
					updatedAt: nowIso
				},
				{
					id: 'lst_3',
					inventoryItemId: 'inv_3',
					slug: 'gb-1937-crown',
					status: 'SOLD',
					targetChannel: 'showcase',
					askingPrice: 45.0,
					currency: 'GBP',
					pricingJson: JSON.stringify({ askingPrice: 45.0, currency: 'GBP' }),
					itemJson: JSON.stringify({ title: '1937 Crown' }),
					createdAt: nowIso,
					updatedAt: nowIso
				}
			])
			.run();

		// 3. Insert customers & active session
		db.insert(customers)
			.values({
				id: 'cus_1',
				email: 'collector@example.com',
				passwordHash: 'hash',
				name: 'Arthur Pendelton',
				emailVerified: true,
				status: 'ACTIVE',
				invoiceRequested: true,
				invoiceApproved: false,
				abandonedLocksCount: 2,
				createdAt: nowIso,
				updatedAt: nowIso
			})
			.run();

		db.insert(customerSessions)
			.values({
				id: 'ses_1',
				customerId: 'cus_1',
				tokenHash: 'tok_1',
				expiresAt: futureIso,
				createdAt: nowIso
			})
			.run();
		recordCollectorPresence('cus_1');

		// 4. Insert orders: 1 PAID, 1 CHECKOUT_LOCK, 1 AWAITING_PAYMENT
		db.insert(orders)
			.values([
				{
					id: 'ord_paid',
					orderNumber: 'OMX-1001',
					customerId: 'cus_1',
					customerEmail: 'collector@example.com',
					customerName: 'Arthur Pendelton',
					status: 'PAID',
					paymentMethod: 'STRIPE',
					subtotalAmount: 45.0,
					shippingOptionId: 'uk',
					shippingLabel: 'UK Post',
					shippingAmount: 1.25,
					totalAmount: 46.25,
					currency: 'GBP',
					shippingAddressJson: '{}',
					createdAt: nowIso,
					updatedAt: nowIso
				},
				{
					id: 'ord_lock',
					orderNumber: 'OMX-1002',
					customerId: 'cus_1',
					customerEmail: 'collector@example.com',
					customerName: 'Arthur Pendelton',
					status: 'CHECKOUT_LOCK',
					paymentMethod: 'PAYPAL',
					subtotalAmount: 120.0,
					shippingOptionId: 'uk',
					shippingLabel: 'UK Post',
					shippingAmount: 1.25,
					totalAmount: 121.25,
					currency: 'GBP',
					shippingAddressJson: '{}',
					expiresAt: futureIso,
					createdAt: nowIso,
					updatedAt: nowIso
				},
				{
					id: 'ord_awaiting',
					orderNumber: 'OMX-1003',
					customerId: 'cus_1',
					customerEmail: 'collector@example.com',
					customerName: 'Arthur Pendelton',
					status: 'AWAITING_PAYMENT',
					paymentMethod: 'INVOICE',
					subtotalAmount: 80.0,
					shippingOptionId: 'uk',
					shippingLabel: 'UK Post',
					shippingAmount: 1.25,
					totalAmount: 81.25,
					currency: 'GBP',
					shippingAddressJson: '{}',
					createdAt: nowIso,
					updatedAt: nowIso
				}
			])
			.run();

		// 5. Insert unacknowledged inquiry
		db.insert(syncEvents)
			.values({
				eventId: 'evt_1',
				timestamp: nowIso,
				type: 'INQUIRY_RECEIVED',
				inventoryItemId: 'inv_1',
				channel: 'showcase',
				payloadJson: '{}',
				acknowledgedAt: null
			})
			.run();

		// 6. Record zero-result collector searches
		recordZeroResultSearch('Rhodesia 1966');
		recordZeroResultSearch('rhodesia   1966 ');
		recordZeroResultSearch('1933 Penny');

		// 7. Call /api/v1/health endpoint
		const token = getConfiguredApiKey();
		const req = new Request('http://localhost/api/v1/health', {
			headers: { Authorization: `Bearer ${token}` }
		});
		const res = await healthGet({
			request: req,
			platform: undefined,
			url: new URL('http://localhost/api/v1/health')
		} as any);

		expect(res.status).toBe(200);
		const body = await res.json();

		expect(body.status).toBe('ok');
		expect(body.healthStatus).toBe('ok');
		expect(body.listingCount).toBe(3);

		expect(body.metrics.actionQueue).toEqual({
			ordersReadyToDispatch: 1,
			ordersAwaitingPayment: 1,
			unreadInquiries: 1,
			unacknowledgedEvents: 1,
			pendingInvoiceRequests: 1,
			totalActionRequired: 3
		});

		expect(body.metrics.shopFloor).toEqual({
			activeCheckoutLocks: 1,
			activeCollectorSessions: 1,
			verifiedCollectors: 1,
			soldLast30Days: 1,
			soldOrdersLast30Days: 1,
			soldItemsLast30Days: 0,
			soldRevenueLast30Days: 46.25,
			abandonedCheckoutLocks: 2
		});

		expect(body.metrics.catalog).toEqual({
			activeCount: 2,
			reservedCount: 0,
			soldCount: 1,
			endedCount: 0,
			totalListedCount: 3,
			activeCatalogValue: 570.5,
			currency: 'GBP',
			listingsMissingImages: 1
		});

		expect(body.metrics.topZeroSearches).toHaveLength(2);
		expect(body.metrics.topZeroSearches[0]).toMatchObject({
			query: 'rhodesia 1966',
			count: 2
		});
		expect(body.metrics.topZeroSearches[1]).toMatchObject({
			query: '1933 penny',
			count: 1
		});

		clearCollectorPresence('cus_1');
		expect(getStorefrontHealthMetrics().shopFloor.activeCollectorSessions).toBe(0);
	});

	it('marks integrity overallStatus as degraded when email delivery reports an error', () => {
		recordEmailErrorForTesting('SMTP authentication failed (535)');
		const metrics = getStorefrontHealthMetrics();

		expect(metrics.integrity.overallStatus).toBe('degraded');
		expect(metrics.integrity.email.status).toBe('error');
		expect(metrics.integrity.email.lastError?.message).toContain('SMTP authentication failed');
		expect(metrics.integrity.email.failedCount).toBe(1);
	});
});
