import { describe, expect, it } from 'vitest';
import {
	buildPayPalSdkUrl,
	computeCheckoutTotals,
	formatInvoiceApprovalPendingMessage,
	formatInvoiceApprovalRequiredMessage,
	formatOnlinePaymentMethodsLabel,
	formatProductCheckoutSummary,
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

	it('formats product checkout summary based on enabled payment methods', () => {
		expect(
			formatProductCheckoutSummary({
				enableStripe: false,
				enablePaypal: true,
				enableInvoice: false
			})
		).toEqual({
			title: 'Secure Online Checkout',
			description: 'Order directly via PayPal.'
		});

		expect(
			formatProductCheckoutSummary({
				enableStripe: false,
				enablePaypal: true,
				enableInvoice: true
			})
		).toEqual({
			title: 'Secure Online Checkout',
			description:
				'Order directly via PayPal. Direct Bank Transfer / BACS, Cheque, and Postal Order available upon approval.'
		});

		expect(
			formatProductCheckoutSummary({
				enableStripe: true,
				enablePaypal: true,
				enableInvoice: true
			})
		).toEqual({
			title: 'Secure Online Checkout',
			description:
				'Order directly via Debit/Credit Card (Stripe) or PayPal. Direct Bank Transfer / BACS, Cheque, and Postal Order available upon approval.'
		});

		expect(
			formatProductCheckoutSummary({
				enableStripe: true,
				enablePaypal: false,
				enableInvoice: false
			})
		).toEqual({
			title: 'Secure Online Checkout',
			description: 'Order directly via Debit/Credit Card (Stripe).'
		});

		expect(
			formatProductCheckoutSummary({
				enableStripe: false,
				enablePaypal: false,
				enableInvoice: true
			})
		).toEqual({
			title: 'Invoice Checkout',
			description:
				'Direct Bank Transfer / BACS, Cheque, and Postal Order available upon approval.'
		});

		expect(
			formatProductCheckoutSummary({
				enableStripe: false,
				enablePaypal: false,
				enableInvoice: false
			})
		).toEqual({
			title: 'Order Inquiry',
			description: 'Contact the seller to arrange payment and ordering.'
		});

		expect(formatProductCheckoutSummary(undefined)).toEqual({
			title: 'Secure Online Checkout',
			description:
				'Order directly via PayPal. Direct Bank Transfer / BACS, Cheque, and Postal Order available upon approval.'
		});
	});

	it('formats online payment labels and invoice approval messages from enabled methods', () => {
		expect(
			formatOnlinePaymentMethodsLabel({ enablePaypal: true, enableStripe: false })
		).toBe('PayPal');
		expect(
			formatOnlinePaymentMethodsLabel({ enablePaypal: false, enableStripe: true })
		).toBe('Stripe');
		expect(
			formatOnlinePaymentMethodsLabel({ enablePaypal: true, enableStripe: true })
		).toBe('PayPal or Stripe');
		expect(
			formatOnlinePaymentMethodsLabel({ enablePaypal: false, enableStripe: false })
		).toBeNull();
		expect(formatOnlinePaymentMethodsLabel(undefined)).toBe('PayPal');

		expect(
			formatInvoiceApprovalPendingMessage({ enablePaypal: true, enableStripe: false })
		).toBe(
			'Your request for Pay by Invoice approval has been sent to the seller. You can pay immediately with PayPal or wait for Backoffice approval.'
		);
		expect(
			formatInvoiceApprovalPendingMessage({ enablePaypal: true, enableStripe: true })
		).toBe(
			'Your request for Pay by Invoice approval has been sent to the seller. You can pay immediately with PayPal or Stripe or wait for Backoffice approval.'
		);
		expect(
			formatInvoiceApprovalPendingMessage({ enablePaypal: false, enableStripe: false })
		).toBe(
			'Your request for Pay by Invoice approval has been sent to the seller. Please wait for Backoffice approval.'
		);

		expect(
			formatInvoiceApprovalRequiredMessage({ enablePaypal: true, enableStripe: false })
		).toBe(
			'Pay by Invoice requires approval on your customer account. Please pay via PayPal or request Invoice Approval from your account.'
		);
		expect(
			formatInvoiceApprovalRequiredMessage({ enablePaypal: false, enableStripe: true })
		).toBe(
			'Pay by Invoice requires approval on your customer account. Please pay via Stripe or request Invoice Approval from your account.'
		);
		expect(
			formatInvoiceApprovalRequiredMessage({ enablePaypal: false, enableStripe: false })
		).toBe(
			'Pay by Invoice requires approval on your customer account. Please request Invoice Approval from your account.'
		);
	});
});
