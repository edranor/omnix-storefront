// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

export type CheckoutPaymentMethod = 'PAYPAL' | 'STRIPE' | 'INVOICE';

export interface CheckoutPaymentFlags {
	enablePaypal?: boolean;
	enableStripe?: boolean;
	enableInvoice?: boolean;
}

export interface CheckoutTaxConfig {
	pluginId: string;
	label: string;
	ratePercent: number;
	applyToCountries?: string[];
	taxShipping?: boolean;
}

export interface CheckoutTaxResult {
	taxAmount: number;
	taxLabel: string;
	isTaxExempt: boolean;
}

export interface CheckoutTotals {
	subtotal: number;
	taxAmount: number;
	taxLabel: string;
	orderTotal: number;
	meetsMinimum: boolean;
	amountNeededToMeetMinimum: number;
}

export function computeCheckoutTax(
	subtotal: number,
	shippingAmount: number,
	countryCode: string | null | undefined,
	taxConfig?: CheckoutTaxConfig | null
): CheckoutTaxResult {
	if (!taxConfig || taxConfig.pluginId !== 'tax:fixed-rate') {
		return {
			taxAmount: 0,
			taxLabel: taxConfig?.label?.trim() || 'Exempt',
			isTaxExempt: true
		};
	}

	const ratePercent = Number(taxConfig.ratePercent);
	if (!Number.isFinite(ratePercent) || ratePercent <= 0) {
		return {
			taxAmount: 0,
			taxLabel: taxConfig.label?.trim() || 'Exempt',
			isTaxExempt: true
		};
	}

	const countries = Array.isArray(taxConfig.applyToCountries)
		? taxConfig.applyToCountries.map((c) => String(c).trim().toUpperCase()).filter(Boolean)
		: [];
	const destCountry = (countryCode || '').trim().toUpperCase();

	if (countries.length > 0 && (!destCountry || !countries.includes(destCountry))) {
		return {
			taxAmount: 0,
			taxLabel: 'Export / Zero-Rated',
			isTaxExempt: true
		};
	}

	const taxableBase = subtotal + (taxConfig.taxShipping ? shippingAmount : 0);
	const taxAmount = Number(((taxableBase * ratePercent) / 100).toFixed(2));
	const taxLabel = taxConfig.label?.trim() || 'Tax';

	return {
		taxAmount,
		taxLabel,
		isTaxExempt: taxAmount === 0
	};
}

export function computeCheckoutTotals(
	items: Array<{ askingPrice?: number | null }>,
	shippingAmount: number,
	minimumBundleValue: number,
	taxContext?: {
		countryCode?: string | null;
		taxConfig?: CheckoutTaxConfig | null;
	}
): CheckoutTotals {
	const subtotal = Number(
		items.reduce((sum, item) => sum + Number(item.askingPrice || 0), 0).toFixed(2)
	);
	const normalizedShipping = Number(Number(shippingAmount || 0).toFixed(2));
	const { taxAmount, taxLabel } = computeCheckoutTax(
		subtotal,
		normalizedShipping,
		taxContext?.countryCode,
		taxContext?.taxConfig
	);
	const orderTotal = Number((subtotal + normalizedShipping + taxAmount).toFixed(2));
	const meetsMinimum = minimumBundleValue <= 0 || subtotal + 0.001 >= minimumBundleValue;
	const amountNeededToMeetMinimum = Math.max(0, Number((minimumBundleValue - subtotal).toFixed(2)));
	return { subtotal, taxAmount, taxLabel, orderTotal, meetsMinimum, amountNeededToMeetMinimum };
}

export function resolveDefaultPaymentMethod(
	current: CheckoutPaymentMethod,
	flags: CheckoutPaymentFlags,
	invoiceApproved: boolean
): CheckoutPaymentMethod {
	if (current === 'PAYPAL' && !flags.enablePaypal) {
		if (flags.enableStripe) return 'STRIPE';
		if (flags.enableInvoice && invoiceApproved) return 'INVOICE';
	} else if (current === 'STRIPE' && !flags.enableStripe) {
		if (flags.enablePaypal) return 'PAYPAL';
		if (flags.enableInvoice && invoiceApproved) return 'INVOICE';
	}
	return current;
}

export function buildPayPalSdkUrl(clientId: string, currency: string): string {
	return `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(clientId)}&currency=${encodeURIComponent(currency)}&intent=capture`;
}

export interface ProductCheckoutSummary {
	title: string;
	description: string;
}

export function formatOnlinePaymentMethodsLabel(flags?: CheckoutPaymentFlags): string | null {
	const enableStripe = flags?.enableStripe ?? false;
	const enablePaypal = flags?.enablePaypal ?? true;

	const methods: string[] = [];
	if (enablePaypal) methods.push('PayPal');
	if (enableStripe) methods.push('Stripe');

	return methods.length > 0 ? methods.join(' or ') : null;
}

export function formatInvoiceApprovalPendingMessage(flags?: CheckoutPaymentFlags): string {
	const onlineLabel = formatOnlinePaymentMethodsLabel(flags);
	if (onlineLabel) {
		return `Your request for Pay by Invoice approval has been sent to the seller. You can pay immediately with ${onlineLabel} or wait for Backoffice approval.`;
	}
	return 'Your request for Pay by Invoice approval has been sent to the seller. Please wait for Backoffice approval.';
}

export function formatInvoiceApprovalRequiredMessage(flags?: CheckoutPaymentFlags): string {
	const onlineLabel = formatOnlinePaymentMethodsLabel(flags);
	if (onlineLabel) {
		return `Pay by Invoice requires approval on your customer account. Please pay via ${onlineLabel} or request Invoice Approval from your account.`;
	}
	return 'Pay by Invoice requires approval on your customer account. Please request Invoice Approval from your account.';
}

export function formatProductCheckoutSummary(
	flags?: CheckoutPaymentFlags
): ProductCheckoutSummary {
	const enableStripe = flags?.enableStripe ?? false;
	const enablePaypal = flags?.enablePaypal ?? true;
	const enableInvoice = flags?.enableInvoice ?? true;

	const onlineMethods: string[] = [];
	if (enableStripe) onlineMethods.push('Debit/Credit Card (Stripe)');
	if (enablePaypal) onlineMethods.push('PayPal');

	const parts: string[] = [];
	if (onlineMethods.length > 0) {
		parts.push(`Order directly via ${onlineMethods.join(' or ')}.`);
	}
	if (enableInvoice) {
		parts.push('Direct Bank Transfer / BACS, Cheque, and Postal Order available upon approval.');
	}

	if (onlineMethods.length > 0) {
		return {
			title: 'Secure Online Checkout',
			description: parts.join(' ')
		};
	}

	if (enableInvoice) {
		return {
			title: 'Invoice Checkout',
			description: parts.join(' ')
		};
	}

	return {
		title: 'Order Inquiry',
		description: 'Contact the seller to arrange payment and ordering.'
	};
}
