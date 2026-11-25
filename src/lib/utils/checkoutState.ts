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
