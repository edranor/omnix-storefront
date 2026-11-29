// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { PriceBandConfig } from '../../utils/priceBands';
import type { AnnouncementStyle } from '../../utils/announcement';
import { DEFAULT_SHIPPING_RATES, type ShippingRateConfig } from '../plugins/types';

export interface PaymentMethodConfig {
	enableStripe: boolean;
	enablePaypal: boolean;
	enableInvoice: boolean;
	paypalEnvironment?: 'sandbox' | 'production';
	paypalClientId?: string;
	paypalClientSecret?: string;
	paypalWebhookId?: string;
	stripePublishableKey?: string;
	stripeSecretKey?: string;
	// Invoicing & Bank Remittance
	invoicePrefix?: string;
	invoiceDueDays?: number;
	invoiceVatNumber?: string;
	bankName?: string;
	bankAccountName?: string;
	bankSortCode?: string;
	bankAccountNumber?: string;
	bankIban?: string;
	invoiceFooterNote?: string;
}

export const DEFAULT_PAYMENT_METHODS: PaymentMethodConfig = {
	enableStripe: false,
	enablePaypal: true,
	enableInvoice: true,
	invoicePrefix: 'INV-',
	invoiceDueDays: 7,
	bankName: 'Barclays Bank UK',
	bankAccountName: 'Omnix Storefront',
	bankSortCode: '20-00-00',
	bankAccountNumber: '12345678',
	invoiceFooterNote:
		'Payment is due within 7 days of invoice date. Please quote your Order Reference on payment transfer.'
};

export interface SmtpServerConfig {
	host?: string;
	port?: number;
	secure?: boolean;
	user?: string;
	pass?: string;
	from?: string;
}

export interface EmailTemplatesConfig {
	dispatchedSubject?: string;
	dispatchedBody?: string;
	invoiceSubject?: string;
	invoiceBody?: string;
	paymentSubject?: string;
	paymentBody?: string;
	enquiryReplySubject?: string;
	enquiryReplyBody?: string;
}

export interface StorefrontAnnouncementBanner {
	enabled: boolean;
	message: string;
	style: AnnouncementStyle;
	linkLabel?: string | null;
	linkUrl?: string | null;
	expiresAt?: string | null;
}

export interface StorefrontConfigPayload {
	branding: {
		storeName: string;
		tagline: string;
		publicUrl?: string | null;
		logoImageHash: string | null;
		heroBannerImageHash: string | null;
		themePreset:
			| 'OMNIX_CLASSIC'
			| 'DARK_VELVET'
			| 'ROYAL_GOLD'
			| 'SLATE_MODERN'
			| 'HERITAGE_GOLD'
			| 'ROYAL_NAVY'
			| 'PHILATELIC_CRIMSON'
			| 'MODERN_SLATE';
		accentColorHex: string;
	};
	contactPage: {
		headline: string;
		bodyMarkdown: string;
		publicEmail: string;
		locationSummary: string;
		enableGeneralInquiryForm: boolean;
	};
	termsPage: {
		headline: string;
		termsMarkdown: string;
		shippingAndReturnsMarkdown: string;
		requireTermsAcknowledgementOnInquiry: boolean;
	};
	aboutPage: {
		headline: string;
		bodyMarkdown: string;
	};
	priceBands?: PriceBandConfig[];
	shippingRates: ShippingRateConfig;
	paymentMethods?: PaymentMethodConfig;
	smtpConfig?: SmtpServerConfig;
	emailTemplates?: EmailTemplatesConfig;
	announcement?: StorefrontAnnouncementBanner | null;
}

export const DEFAULT_STOREFRONT_CONFIG: StorefrontConfigPayload = {
	branding: {
		storeName: 'Omnix Storefront',
		tagline: 'Numismatics & Collectables Showcase',
		publicUrl: null,
		logoImageHash: null,
		heroBannerImageHash: null,
		themePreset: 'OMNIX_CLASSIC',
		accentColorHex: '#1976D2'
	},
	aboutPage: {
		headline: 'About Omnix Storefront',
		bodyMarkdown:
			'Welcome to **Omnix Storefront**—an online numismatics and collectibles showcase.\n\nBrowse our comprehensive catalog of coins, banknotes, and historical items. You can filter by country, reign, denomination, and price tier, or reach out directly using our contact form.\n\n### Ordering & Payment Options\nSeveral payment and ordering options can be configured:\n\n- Online credit/debit card checkout via Stripe\n- Direct PayPal checkout\n- Bank transfer and invoice requests\n- Cheques and postal want-lists\n\nFeel free to get in touch if you have any questions about specific items in the catalog!'
	},
	contactPage: {
		headline: 'Contact Omnix Storefront',
		bodyMarkdown:
			'Have a question about an item in our catalog, want to arrange an alternative payment method, or have a specific item on your want-list? Drop us a message below.\n\nWe are always pleased to assist fellow collectors with inquiries, order requests, and collection want-lists.',
		publicEmail: 'info@example.com',
		locationSummary: 'United Kingdom',
		enableGeneralInquiryForm: true
	},
	termsPage: {
		headline: 'Terms and Conditions',
		termsMarkdown:
			'1. All items are subject to availability and prior sale.\n2. All items are guaranteed genuine.\n3. You may return any item for any reason within 10 days of receipt.\n4. If you have any questions or need help placing your order, please reach out via our Contact page or email info@example.com.\n5. All orders are shipped via Royal Mail within three business days of an order being placed, unless otherwise notified. Registered or insured postage is recommended for higher-value items.\n6. Any and all information collected on this site is kept strictly confidential and will not be sold or disclosed to third parties.\n7. All transactions are in UK Pounds Sterling (£ GBP) unless previously agreed otherwise.\n8. Flat-rate shipping fees: UK £1.25, Europe £4.00, Rest of the World £6.00.\n9. Unfortunately, due to losses in the post, items can no longer be sent to Russia unless it is clearly understood that the buyer accepts all transit risks.',
		shippingAndReturnsMarkdown: '',
		requireTermsAcknowledgementOnInquiry: true
	},
	shippingRates: DEFAULT_SHIPPING_RATES,
	paymentMethods: DEFAULT_PAYMENT_METHODS,
	emailTemplates: {
		dispatchedSubject: '{storeName} — Order {orderNumber} Dispatched',
		dispatchedBody:
			'Hello {customerName},\n\nGreat news! Your order {orderNumber} has been dispatched via {shippingMethod}.{trackingInfo}\n\nThank you for collecting with {storeName}!',
		invoiceSubject: '{storeName} — Invoice Order Received ({orderNumber})',
		invoiceBody:
			'Hello {customerName},\n\nThank you for your order {orderNumber} ({itemCount} item(s), Total: £{totalAmount}).\n\nYour items are reserved while we prepare and send your invoice.\n\nBest regards,\n{storeName}',
		paymentSubject: '{storeName} — Payment Confirmed for Order {orderNumber}',
		paymentBody:
			'Hello {customerName},\n\nWe have received your {paymentMethod} payment of £{totalAmount} for Order {orderNumber}.\n\nYour items are now being prepared for dispatch to:\n{shippingAddress}\n\nBest regards,\n{storeName}'
	},
	announcement: null
};
