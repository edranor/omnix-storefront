import { describe, expect, it } from 'vitest';
import {
	buildPayPalSdkUrl,
	computeCheckoutTotals,
	resolveDefaultPaymentMethod
} from './checkoutState';

describe('checkoutState helpers', () => {
	it('computes subtotal, orderTotal, and minimum bundle satisfaction accurately', () => {
		const totals = computeCheckoutTotals(
			[{ askingPrice: 1.5 }, { askingPrice: 2.0 }],
			1.25,
			5.0
		);
		expect(totals.subtotal).toBe(3.5);
		expect(totals.orderTotal).toBe(4.75);
		expect(totals.meetsMinimum).toBe(false);
		expect(totals.amountNeededToMeetMinimum).toBe(1.5);

		const met = computeCheckoutTotals([{ askingPrice: 5.0 }], 1.25, 5.0);
		expect(met.meetsMinimum).toBe(true);
		expect(met.amountNeededToMeetMinimum).toBe(0);
	});

	it('falls back to an enabled payment method when current selection is disabled', () => {
		expect(
			resolveDefaultPaymentMethod(
				'PAYPAL',
				{ enablePaypal: false, enableStripe: true, enableInvoice: true },
				false
			)
		).toBe('STRIPE');

		expect(
			resolveDefaultPaymentMethod(
				'PAYPAL',
				{ enablePaypal: false, enableStripe: false, enableInvoice: true },
				true
			)
		).toBe('INVOICE');

		expect(
			resolveDefaultPaymentMethod(
				'STRIPE',
				{ enablePaypal: true, enableStripe: false, enableInvoice: true },
				false
			)
		).toBe('PAYPAL');

		expect(
			resolveDefaultPaymentMethod(
				'PAYPAL',
				{ enablePaypal: true, enableStripe: true, enableInvoice: true },
				true
			)
		).toBe('PAYPAL');
	});

	it('builds an encoded PayPal SDK URL', () => {
		expect(buildPayPalSdkUrl('client_123', 'GBP')).toBe(
			'https://www.paypal.com/sdk/js?client-id=client_123&currency=GBP&intent=capture'
		);
	});
});
