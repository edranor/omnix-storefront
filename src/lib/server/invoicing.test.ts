// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from 'vitest';
import {
	buildCommercialInvoiceData,
	renderInvoiceEmailText,
	renderInvoiceEmailHtml
} from './invoicing';
import { DEFAULT_STOREFRONT_CONFIG } from './db';
import type { orders, orderItems } from './db/schema';

describe('Commercial Invoicing Engine', () => {
	const sampleOrder: typeof orders.$inferSelect = {
		id: 'ord_test_123',
		orderNumber: 'ORD-2026-0279',
		customerId: 'cust_456',
		customerEmail: 'collector@example.com',
		customerName: 'Arthur Collector',
		status: 'AWAITING_PAYMENT',
		paymentMethod: 'INVOICE',
		paymentReference: null,
		subtotalAmount: 1.1,
		shippingOptionId: 'uk_1st',
		shippingLabel: 'Royal Mail 1st Class (UK only)',
		shippingAmount: 1.25,
		taxAmount: 0.0,
		taxLabel: 'Exempt',
		totalAmount: 2.35,
		currency: 'GBP',
		shippingAddressJson: JSON.stringify({
			recipientName: 'Robert Scott',
			line1: '2 Gardiner House',
			line2: 'Looms Lane',
			city: 'Bury St. Edmunds',
			county: 'Suffolk',
			postcode: 'IP33 1HF',
			countryName: 'United Kingdom'
		}),
		customerNote: null,
		invoiceSentAt: null,
		paidAt: null,
		dispatchedAt: null,
		trackingNumber: null,
		trackingCarrier: null,
		expiresAt: '2026-11-19T17:11:01.510Z',
		createdAt: '2026-11-12T17:11:01.510Z',
		updatedAt: '2026-11-12T17:11:01.510Z'
	};

	const sampleItems: Array<typeof orderItems.$inferSelect> = [
		{
			id: 'ori_1',
			orderId: 'ord_test_123',
			inventoryItemId: 'inv_1',
			listingId: 'lst_1',
			sku: 'COIN-10678',
			title: 'Dominican Republic 1993 1 Peso',
			price: 0.25,
			currency: 'GBP',
			primaryImageHash: null
		},
		{
			id: 'ori_2',
			orderId: 'ord_test_123',
			inventoryItemId: 'inv_2',
			listingId: 'lst_2',
			sku: 'COIN-11365',
			title: 'Dominican Republic 2000 1 Peso',
			price: 0.3,
			currency: 'GBP',
			primaryImageHash: null
		}
	];

	it('builds structured commercial invoice data with bank remittance details', () => {
		const inv = buildCommercialInvoiceData(sampleOrder, sampleItems, DEFAULT_STOREFRONT_CONFIG);
		expect(inv.orderNumber).toBe('ORD-2026-0279');
		expect(inv.invoiceNumber).toBe('INV-ORD-2026-0279');
		expect(inv.status).toBe('AWAITING_PAYMENT');
		expect(inv.totalAmount).toBe(2.35);
		expect(inv.items).toHaveLength(2);
		expect(inv.bankDetails.bankName).toBe('Barclays Bank UK');
		expect(inv.bankDetails.sortCode).toBe('20-00-00');
		expect(inv.bankDetails.accountNumber).toBe('12345678');
		expect(inv.shippingAddress?.recipientName).toBe('Robert Scott');
		expect(inv.invoiceUrl).toContain('/account/orders/ORD-2026-0279/invoice');
	});

	it('renders full text invoice email with line items and bank remittance box', () => {
		const inv = buildCommercialInvoiceData(sampleOrder, sampleItems, DEFAULT_STOREFRONT_CONFIG);
		const text = renderInvoiceEmailText(inv);
		expect(text).toContain('COMMERCIAL INVOICE: INV-ORD-2026-0279');
		expect(text).toContain('Dominican Republic 1993 1 Peso [COIN-10678]');
		expect(text).toContain('TOTAL DUE:');
		expect(text).toContain('BANK TRANSFER / REMITTANCE DETAILS');
		expect(text).toContain('Sort Code:        20-00-00');
		expect(text).toContain('Payment Reference:ORD-2026-0279');
		expect(text).toContain('/account/orders/ORD-2026-0279/invoice');
	});

	it('renders clean HTML invoice email with itemized table and action button', () => {
		const inv = buildCommercialInvoiceData(sampleOrder, sampleItems, DEFAULT_STOREFRONT_CONFIG);
		const html = renderInvoiceEmailHtml(inv);
		expect(html).toContain('INV-ORD-2026-0279');
		expect(html).toContain('Dominican Republic 1993 1 Peso');
		expect(html).toContain('#COIN-10678');
		expect(html).toContain('TOTAL DUE:');
		expect(html).toContain('Bank Transfer / Remittance Details');
		expect(html).toContain('20-00-00');
		expect(html).toContain('View & Print Full Invoice Online');
	});
});
