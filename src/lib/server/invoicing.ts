// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { eq, like } from 'drizzle-orm';
import {
	getDb,
	getStorefrontConfigPayload,
	type PaymentMethodConfig,
	type StorefrontConfigPayload
} from './db';
import { orders, orderItems, customers } from './db/schema';
import { sendTransactionalEmail } from './email';
import { sanitizeUrl } from '$lib/utils/markdown';
import { formatNumismaticTitle } from '$lib/utils/numismatics';

function escapeHtml(raw: string | null | undefined): string {
	if (!raw) return '';
	return raw
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

export function generateOrderNumber(
	db: Pick<ReturnType<typeof getDb>, 'select'> = getDb()
): string {
	const year = new Date().getUTCFullYear();
	const prefix = `ORD-${year}-`;
	const matchingOrders = db
		.select({ orderNumber: orders.orderNumber })
		.from(orders)
		.where(like(orders.orderNumber, `${prefix}%`))
		.all();

	let maxSeq = 0;
	for (const row of matchingOrders) {
		const seqPart = row.orderNumber.slice(prefix.length);
		const num = parseInt(seqPart, 10);
		if (!Number.isNaN(num) && num > maxSeq) {
			maxSeq = num;
		}
	}

	let nextSeq = maxSeq + 1;
	while (true) {
		const candidate = `${prefix}${String(nextSeq).padStart(4, '0')}`;
		const existing = db
			.select({ id: orders.id })
			.from(orders)
			.where(eq(orders.orderNumber, candidate))
			.get();
		if (!existing) {
			return candidate;
		}
		nextSeq++;
	}
}

export interface CommercialInvoicePayload {
	orderId: string;
	orderNumber: string;
	invoiceNumber: string;
	status: string;
	createdAt: string;
	dueDate: string;
	customerName: string;
	customerEmail: string;
	shippingAddress: {
		recipientName?: string;
		line1?: string;
		line2?: string | null;
		city?: string;
		county?: string | null;
		postcode?: string;
		countryName?: string;
	} | null;
	items: Array<{
		sku: string | null;
		title: string;
		price: number;
		currency: string;
	}>;
	subtotalAmount: number;
	shippingLabel: string;
	shippingAmount: number;
	taxAmount: number;
	taxLabel: string;
	totalAmount: number;
	currency: string;
	paymentMethod: string;
	bankDetails: {
		bankName: string;
		accountName: string;
		sortCode: string;
		accountNumber: string;
		iban?: string;
	};
	vatNumber?: string;
	footerNote: string;
	storeName: string;
	storeEmail: string;
	storeAddress: string;
	invoiceUrl: string;
}

export function buildCommercialInvoiceData(
	orderRow: typeof orders.$inferSelect,
	itemRows: Array<typeof orderItems.$inferSelect>,
	config: StorefrontConfigPayload
): CommercialInvoicePayload {
	const pm: Partial<PaymentMethodConfig> = config.paymentMethods ?? {};
	const prefix = pm.invoicePrefix?.trim() || 'INV-';
	const invoiceNumber = orderRow.orderNumber.startsWith(prefix)
		? orderRow.orderNumber
		: `${prefix}${orderRow.orderNumber}`;

	const createdDate = new Date(orderRow.createdAt);
	const dueDays = pm.invoiceDueDays && pm.invoiceDueDays > 0 ? pm.invoiceDueDays : 7;
	const dueDate = orderRow.expiresAt
		? new Date(orderRow.expiresAt)
		: new Date(createdDate.getTime() + dueDays * 24 * 60 * 60 * 1000);

	let shippingAddress = null;
	try {
		shippingAddress = JSON.parse(orderRow.shippingAddressJson);
	} catch {}

	const publicBaseUrl = (config.branding.publicUrl || '').replace(/\/+$/, '');
	const invoiceUrl = publicBaseUrl
		? `${publicBaseUrl}/account/orders/${orderRow.orderNumber}/invoice`
		: `/account/orders/${orderRow.orderNumber}/invoice`;

	const storeEmail = config.contactPage.publicEmail || 'info@omnix.local';
	const storeAddress = config.contactPage.locationSummary || 'United Kingdom';

	const bankDetails = {
		bankName: pm.bankName?.trim() || 'Barclays Bank UK',
		accountName: pm.bankAccountName?.trim() || config.branding.storeName || 'Omnix Storefront',
		sortCode: pm.bankSortCode?.trim() || '20-00-00',
		accountNumber: pm.bankAccountNumber?.trim() || '12345678',
		iban: pm.bankIban?.trim() || undefined
	};

	const footerNote =
		pm.invoiceFooterNote?.trim() ||
		'Payment is due within 7 days of invoice date. Please quote your Order Reference on payment transfer. Title remains with vendor until cleared funds received.';

	return {
		orderId: orderRow.id,
		orderNumber: orderRow.orderNumber,
		invoiceNumber,
		status: orderRow.status,
		createdAt: createdDate.toISOString().slice(0, 10),
		dueDate: dueDate.toISOString().slice(0, 10),
		customerName: orderRow.customerName,
		customerEmail: orderRow.customerEmail,
		shippingAddress,
		items: itemRows.map((it) => ({
			sku: it.sku,
			title: formatNumismaticTitle(it.title) || it.title,
			price: Number(it.price),
			currency: it.currency || orderRow.currency
		})),
		subtotalAmount: Number(orderRow.subtotalAmount),
		shippingLabel: orderRow.shippingLabel,
		shippingAmount: Number(orderRow.shippingAmount),
		taxAmount: Number(orderRow.taxAmount ?? 0),
		taxLabel: orderRow.taxLabel || 'Exempt',
		totalAmount: Number(orderRow.totalAmount),
		currency: orderRow.currency,
		paymentMethod: orderRow.paymentMethod,
		bankDetails,
		vatNumber: pm.invoiceVatNumber?.trim() || undefined,
		footerNote,
		storeName: config.branding.storeName,
		storeEmail,
		storeAddress,
		invoiceUrl
	};
}

export function renderInvoiceEmailText(inv: CommercialInvoicePayload): string {
	const sym = inv.currency === 'GBP' ? '£' : inv.currency === 'EUR' ? '€' : '$';
	const addrLines = [
		inv.shippingAddress?.recipientName || inv.customerName,
		inv.shippingAddress?.line1,
		inv.shippingAddress?.line2,
		inv.shippingAddress?.city,
		inv.shippingAddress?.county,
		inv.shippingAddress?.postcode,
		inv.shippingAddress?.countryName
	].filter(Boolean);

	const itemsList = inv.items
		.map((item) => {
			const skuTag = item.sku ? ` [${item.sku}]` : '';
			return ` • ${item.title}${skuTag} — ${sym}${item.price.toFixed(2)}`;
		})
		.join('\n');

	const isPaid = inv.status === 'PAID' || inv.status === 'DISPATCHED';
	const isCancelled = inv.status === 'CANCELLED';

	let bankSection = '';
	if (!isPaid && !isCancelled) {
		bankSection = `
BANK TRANSFER / REMITTANCE DETAILS FOR PAYMENT:
------------------------------------------------------------
Bank Name:        ${inv.bankDetails.bankName}
Account Name:     ${inv.bankDetails.accountName}
Sort Code:        ${inv.bankDetails.sortCode}
Account Number:   ${inv.bankDetails.accountNumber}
${inv.bankDetails.iban ? `IBAN:             ${inv.bankDetails.iban}\n` : ''}Payment Reference:${inv.orderNumber}  <-- Please quote as transfer reference
------------------------------------------------------------`;
	}

	return `COMMERCIAL INVOICE: ${inv.invoiceNumber}
${inv.storeName} — Official Order Invoice
Order Reference: ${inv.orderNumber}
Issue Date:      ${inv.createdAt}
Payment Due:     ${isPaid ? 'PAID IN FULL' : `${inv.dueDate} (Due within 7 days)`}
Status:          ${inv.status}

BILL TO / SHIP TO:
${addrLines.join('\n')}
Email: ${inv.customerEmail}

ITEMIZED ORDER SUMMARY:
------------------------------------------------------------
${itemsList}
------------------------------------------------------------
Subtotal:                       ${sym}${inv.subtotalAmount.toFixed(2)}
Shipping (${inv.shippingLabel}): ${sym}${inv.shippingAmount.toFixed(2)}
Tax (${inv.taxLabel}):                  ${sym}${inv.taxAmount.toFixed(2)}
TOTAL ${isPaid ? 'PAID' : 'DUE'}:                     ${sym}${inv.totalAmount.toFixed(2)}
${bankSection}

VIEW & PRINT YOUR OFFICIAL INVOICE ONLINE:
${inv.invoiceUrl}

${inv.footerNote}

Thank you for collecting with ${inv.storeName}!
If you have any questions, please contact ${inv.storeEmail}.
`;
}

export function renderInvoiceEmailHtml(inv: CommercialInvoicePayload): string {
	const sym = inv.currency === 'GBP' ? '£' : inv.currency === 'EUR' ? '€' : '$';
	const isPaid = inv.status === 'PAID' || inv.status === 'DISPATCHED';
	const isCancelled = inv.status === 'CANCELLED';
	const addrLines = [
		inv.shippingAddress?.recipientName || inv.customerName,
		inv.shippingAddress?.line1,
		inv.shippingAddress?.line2,
		inv.shippingAddress?.city,
		inv.shippingAddress?.county,
		inv.shippingAddress?.postcode,
		inv.shippingAddress?.countryName
	].filter(Boolean);

	const itemRows = inv.items
		.map(
			(item) => `
		<tr style="border-bottom: 1px solid #e7e5e4;">
			<td style="padding: 10px 8px; font-size: 13px; color: #1c1917;">
				<strong>${escapeHtml(item.title)}</strong>
				${item.sku ? `<div style="font-family: monospace; font-size: 11px; color: #78716c;">#${escapeHtml(item.sku)}</div>` : ''}
			</td>
			<td style="padding: 10px 8px; text-align: right; font-family: monospace; font-weight: 600; font-size: 13px; color: #1c1917;">
				${sym}${item.price.toFixed(2)}
			</td>
		</tr>`
		)
		.join('');

	const bankBox = !isPaid && !isCancelled
		? `
	<div style="margin-top: 24px; padding: 16px; background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px;">
		<h3 style="margin: 0 0 10px 0; font-size: 13px; font-weight: 700; color: #166534; text-transform: uppercase; letter-spacing: 0.5px;">
			Bank Transfer / Remittance Details
		</h3>
		<table style="width: 100%; font-size: 12px; color: #14532d; border-collapse: collapse;">
			<tr><td style="padding: 3px 0; font-weight: 600; width: 140px;">Bank:</td><td>${escapeHtml(inv.bankDetails.bankName)}</td></tr>
			<tr><td style="padding: 3px 0; font-weight: 600;">Beneficiary Name:</td><td>${escapeHtml(inv.bankDetails.accountName)}</td></tr>
			<tr><td style="padding: 3px 0; font-weight: 600;">Sort Code:</td><td style="font-family: monospace; font-weight: 700;">${escapeHtml(inv.bankDetails.sortCode)}</td></tr>
			<tr><td style="padding: 3px 0; font-weight: 600;">Account Number:</td><td style="font-family: monospace; font-weight: 700;">${escapeHtml(inv.bankDetails.accountNumber)}</td></tr>
			${inv.bankDetails.iban ? `<tr><td style="padding: 3px 0; font-weight: 600;">IBAN:</td><td style="font-family: monospace;">${escapeHtml(inv.bankDetails.iban)}</td></tr>` : ''}
			<tr><td style="padding: 3px 0; font-weight: 600;">Payment Reference:</td><td style="font-family: monospace; font-weight: 700; color: #047857;">${escapeHtml(inv.orderNumber)} (Please quote on transfer)</td></tr>
		</table>
	</div>`
		: '';

	const safeInvoiceUrl = escapeHtml(sanitizeUrl(inv.invoiceUrl));

	return `
<!DOCTYPE html>
<html>
<head>
	<meta charset="utf-8">
	<title>Invoice ${escapeHtml(inv.invoiceNumber)}</title>
</head>
<body style="margin: 0; padding: 20px; background-color: #fafaf9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
	<div style="max-width: 640px; margin: 0 auto; background-color: #ffffff; border: 1px solid #e7e5e4; border-radius: 12px; overflow: hidden; box-shadow: 0 1px 3px rgba(0,0,0,0.05);">
		<!-- Header -->
		<div style="background-color: #1e293b; color: #ffffff; padding: 24px;">
			<table style="width: 100%; border-collapse: collapse;">
				<tr>
					<td style="vertical-align: top;">
						<h1 style="margin: 0; font-size: 20px; font-weight: 700; color: #ffffff;">${escapeHtml(inv.storeName)}</h1>
						<div style="font-size: 12px; color: #94a3b8; margin-top: 4px;">Commercial Invoice</div>
					</td>
					<td style="text-align: right; vertical-align: top;">
						<div style="font-size: 16px; font-weight: 700; color: #38bdf8;">${escapeHtml(inv.invoiceNumber)}</div>
						<div style="font-size: 11px; color: #94a3b8; margin-top: 2px;">Order Ref: <strong>${escapeHtml(inv.orderNumber)}</strong></div>
						<div style="font-size: 11px; color: #94a3b8;">Date: ${escapeHtml(inv.createdAt)}</div>
						<div style="display: inline-block; margin-top: 6px; padding: 2px 8px; border-radius: 4px; font-size: 11px; font-weight: 700; background-color: ${isPaid ? '#15803d' : '#b45309'}; color: #ffffff;">
							${isPaid ? 'PAID' : `DUE: ${escapeHtml(inv.dueDate)}`}
						</div>
					</td>
				</tr>
			</table>
		</div>

		<!-- Address & Meta -->
		<div style="padding: 24px; border-bottom: 1px solid #f5f5f4;">
			<table style="width: 100%; border-collapse: collapse; font-size: 12px;">
				<tr>
					<td style="vertical-align: top; width: 50%;">
						<div style="font-weight: 700; color: #78716c; text-transform: uppercase; margin-bottom: 4px;">Invoice To:</div>
						<div style="color: #1c1917; line-height: 1.5;">
							${addrLines.map((l) => `<div>${escapeHtml(l)}</div>`).join('')}
							<div style="color: #0284c7; margin-top: 2px;">${escapeHtml(inv.customerEmail)}</div>
						</div>
					</td>
					<td style="vertical-align: top; width: 50%; text-align: right;">
						<div style="font-weight: 700; color: #78716c; text-transform: uppercase; margin-bottom: 4px;">Seller Details:</div>
						<div style="color: #1c1917; line-height: 1.5;">
							<div>${escapeHtml(inv.storeName)}</div>
							<div>${escapeHtml(inv.storeAddress)}</div>
							<div style="color: #0284c7;">${escapeHtml(inv.storeEmail)}</div>
							${inv.vatNumber ? `<div>VAT Reg: <strong>${escapeHtml(inv.vatNumber)}</strong></div>` : ''}
						</div>
					</td>
				</tr>
			</table>
		</div>

		<!-- Items Table -->
		<div style="padding: 24px;">
			<table style="width: 100%; border-collapse: collapse; margin-bottom: 16px;">
				<thead>
					<tr style="border-bottom: 2px solid #e7e5e4;">
						<th style="padding: 8px; text-align: left; font-size: 11px; font-weight: 700; color: #78716c; text-transform: uppercase;">Item / SKU</th>
						<th style="padding: 8px; text-align: right; font-size: 11px; font-weight: 700; color: #78716c; text-transform: uppercase;">Price</th>
					</tr>
				</thead>
				<tbody>
					${itemRows}
				</tbody>
			</table>

			<!-- Totals -->
			<table style="width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 12px;">
				<tr>
					<td style="padding: 4px 8px; text-align: right; color: #78716c;">Subtotal:</td>
					<td style="padding: 4px 8px; text-align: right; font-family: monospace; width: 120px;">${sym}${inv.subtotalAmount.toFixed(2)}</td>
				</tr>
				<tr>
					<td style="padding: 4px 8px; text-align: right; color: #78716c;">Shipping (${escapeHtml(inv.shippingLabel)}):</td>
					<td style="padding: 4px 8px; text-align: right; font-family: monospace;">${sym}${inv.shippingAmount.toFixed(2)}</td>
				</tr>
				${
					inv.taxAmount > 0
						? `<tr>
					<td style="padding: 4px 8px; text-align: right; color: #78716c;">Tax (${escapeHtml(inv.taxLabel)}):</td>
					<td style="padding: 4px 8px; text-align: right; font-family: monospace;">${sym}${inv.taxAmount.toFixed(2)}</td>
				</tr>`
						: ''
				}
				<tr style="border-top: 2px solid #1c1917;">
					<td style="padding: 8px; text-align: right; font-weight: 700; font-size: 15px; color: #1c1917;">TOTAL ${isPaid ? 'PAID' : 'DUE'}:</td>
					<td style="padding: 8px; text-align: right; font-family: monospace; font-weight: 700; font-size: 16px; color: #1c1917;">${sym}${inv.totalAmount.toFixed(2)}</td>
				</tr>
			</table>

			${bankBox}

			<!-- Action Button -->
			<div style="margin-top: 24px; text-align: center;">
				<a href="${safeInvoiceUrl}" style="display: inline-block; padding: 10px 24px; background-color: #0284c7; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 13px; border-radius: 6px;">
					View & Print Full Invoice Online
				</a>
			</div>

			<!-- Footer note -->
			<div style="margin-top: 24px; padding-top: 16px; border-top: 1px solid #e7e5e4; font-size: 11px; color: #78716c; line-height: 1.5; text-align: center;">
				${escapeHtml(inv.footerNote)}
			</div>
		</div>
	</div>
</body>
</html>`;
}

export async function sendCommercialInvoiceEmail(
	orderId: string,
	db = getDb()
): Promise<boolean> {
	const orderRow = db.select().from(orders).where(eq(orders.id, orderId)).get();
	if (!orderRow) return false;

	const itemRows = db.select().from(orderItems).where(eq(orderItems.orderId, orderId)).all();
	const config = getStorefrontConfigPayload(db);

	const invData = buildCommercialInvoiceData(orderRow, itemRows, config);
	const subject = `${invData.storeName} — Commercial Invoice ${invData.invoiceNumber} (Order ${invData.orderNumber})`;
	const text = renderInvoiceEmailText(invData);
	const html = renderInvoiceEmailHtml(invData);

	await sendTransactionalEmail({
		to: invData.customerEmail,
		subject,
		text,
		html
	});

	const nowIso = new Date().toISOString();
	db.update(orders)
		.set({
			invoiceSentAt: nowIso,
			updatedAt: nowIso
		})
		.where(eq(orders.id, orderId))
		.run();

	return true;
}
