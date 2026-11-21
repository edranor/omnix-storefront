export type CheckoutPaymentMethod = 'PAYPAL' | 'STRIPE' | 'INVOICE';

export interface CheckoutPaymentFlags {
	enablePaypal?: boolean;
	enableStripe?: boolean;
	enableInvoice?: boolean;
}

export interface CheckoutTotals {
	subtotal: number;
	orderTotal: number;
	meetsMinimum: boolean;
	amountNeededToMeetMinimum: number;
}

export function computeCheckoutTotals(
	items: Array<{ askingPrice?: number | null }>,
	shippingAmount: number,
	minimumBundleValue: number
): CheckoutTotals {
	const subtotal = items.reduce((sum, item) => sum + Number(item.askingPrice || 0), 0);
	const orderTotal = Number((subtotal + shippingAmount).toFixed(2));
	const meetsMinimum = minimumBundleValue <= 0 || subtotal + 0.001 >= minimumBundleValue;
	const amountNeededToMeetMinimum = Math.max(0, minimumBundleValue - subtotal);
	return { subtotal, orderTotal, meetsMinimum, amountNeededToMeetMinimum };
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
