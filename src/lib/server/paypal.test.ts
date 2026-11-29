// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { buildPayPalOrderPayload } from './paypal';

describe('buildPayPalOrderPayload', () => {
	it('pre-fills payer name, email, billing address, and locked shipping address when complete', () => {
		const payload = buildPayPalOrderPayload({
			orderId: 'ord_01TEST',
			orderNumber: 'ORD-2026-0001',
			amount: 42.5,
			currency: 'gbp',
			customerName: 'Arthur Collector',
			customerEmail: 'collector@example.com',
			shippingAddress: {
				recipientName: 'Arthur J Collector',
				line1: '10 Downing Street',
				line2: 'Westminster',
				city: 'London',
				county: 'Greater London',
				postcode: 'SW1A 2AA',
				countryCode: 'gb'
			}
		}) as any;

		expect(payload.intent).toBe('CAPTURE');
		expect(payload.application_context).toEqual({
			user_action: 'PAY_NOW',
			shipping_preference: 'SET_PROVIDED_ADDRESS'
		});
		expect(payload.payer).toEqual({
			email_address: 'collector@example.com',
			name: { given_name: 'Arthur', surname: 'J Collector' },
			address: {
				address_line_1: '10 Downing Street',
				address_line_2: 'Westminster',
				admin_area_2: 'London',
				admin_area_1: 'Greater London',
				postal_code: 'SW1A 2AA',
				country_code: 'GB'
			}
		});
		expect(payload.purchase_units[0].shipping).toEqual({
			name: { full_name: 'Arthur J Collector' },
			address: {
				address_line_1: '10 Downing Street',
				address_line_2: 'Westminster',
				admin_area_2: 'London',
				admin_area_1: 'Greater London',
				postal_code: 'SW1A 2AA',
				country_code: 'GB'
			}
		});
	});

	it('falls back to NO_SHIPPING and omits invalid address when countryCode or line1 is missing', () => {
		const payload = buildPayPalOrderPayload({
			orderId: 'ord_02TEST',
			orderNumber: 'ORD-2026-0002',
			amount: 15,
			currency: 'GBP',
			customerName: 'Madonna',
			customerEmail: 'madonna@example.com',
			shippingAddress: {
				line1: '123 High St',
				countryCode: 'INVALID'
			}
		}) as any;

		expect(payload.application_context.shipping_preference).toBe('NO_SHIPPING');
		expect(payload.purchase_units[0].shipping).toBeUndefined();
		expect(payload.payer).toEqual({
			email_address: 'madonna@example.com',
			name: { given_name: 'Madonna' }
		});
	});

	it('omits payer block when no customer details are provided', () => {
		const payload = buildPayPalOrderPayload({
			orderId: 'ord_03TEST',
			orderNumber: 'ORD-2026-0003',
			amount: 10,
			currency: 'GBP'
		}) as any;

		expect(payload.payer).toBeUndefined();
		expect(payload.application_context.shipping_preference).toBe('NO_SHIPPING');
	});

	it('normalizes UK country code to GB and handles numeric postcodes safely', () => {
		const payload = buildPayPalOrderPayload({
			orderId: 'ord_04TEST',
			orderNumber: 'ORD-2026-0004',
			amount: 25,
			currency: 'GBP',
			customerName: 'Jane Doe',
			shippingAddress: {
				line1: '1 High Street',
				postcode: 90210 as unknown as string,
				countryCode: 'uk'
			}
		}) as any;

		expect(payload.application_context.shipping_preference).toBe('SET_PROVIDED_ADDRESS');
		expect(payload.payer.address).toEqual({
			address_line_1: '1 High Street',
			postal_code: '90210',
			country_code: 'GB'
		});
	});
});
