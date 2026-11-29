// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createHash } from 'node:crypto';

export interface OcfAddressInput {
	id?: string | null;
	label?: string | null;
	recipientName?: string | null;
	recipient_name?: string | null;
	line1?: string | null;
	line2?: string | null;
	city?: string | null;
	county?: string | null;
	postcode?: string | null;
	countryCode?: string | null;
	country_code?: string | null;
	countryName?: string | null;
	country_name?: string | null;
	isDefault?: boolean | null;
	is_default?: boolean | null;
}

export interface OcfCustomerInput {
	id?: string | null;
	name?: string | null;
	email?: string | null;
	phone?: string | null;
	status?: string | null;
	emailVerified?: boolean | null;
	invoiceRequested?: boolean | null;
	invoiceApproved?: boolean | null;
	notes?: string | null;
	orderCount?: number | null;
	totalSpend?: number | null;
	totalSpent?: number | null;
	addresses?: OcfAddressInput[] | null;
	createdAt?: string | null;
	updatedAt?: string | null;
}

export interface OcfOrderItemInput {
	id?: string | null;
	inventoryItemId?: string | null;
	referenceItemId?: string | null;
	listingId?: string | null;
	sku?: string | null;
	drupalNid?: number | string | null;
	title?: string | null;
	price?: number | null;
	soldPrice?: number | null;
	currency?: string | null;
	primaryImageHash?: string | null;
	primary_image_hash?: string | null;
}

export interface OcfOrderInput {
	id?: string | null;
	orderId?: number | string | null;
	orderNumber?: string | null;
	orderReference?: string | null;
	customerId?: string | null;
	status?: string | null;
	paymentMethod?: string | null;
	paymentReference?: string | null;
	customerName?: string | null;
	customerEmail?: string | null;
	subtotalAmount?: number | null;
	shippingOptionId?: string | null;
	shippingLabel?: string | null;
	shippingAmount?: number | null;
	taxAmount?: number | null;
	taxLabel?: string | null;
	orderDate?: string | null;
	createdAt?: string | null;
	updatedAt?: string | null;
	paidAt?: string | null;
	dispatchedAt?: string | null;
	trackingNumber?: string | null;
	customerNote?: string | null;
	shippingAddressJson?: string | null;
	shippingAddress?: Record<string, unknown> | null;
	currency?: string | null;
	totalAmount?: number | null;
	items?: OcfOrderItemInput[] | null;
}

export interface OcfCatalogItemInput {
	id?: string | null;
	inventoryItemId?: string | null;
	sku?: string | null;
	title?: string | null;
	country?: string | null;
	denomination?: string | null;
	face_value?: string | null;
	year?: number | string | null;
	status?: string | null;
	sell_price?: number | null;
	sold_price?: number | null;
	sold_date?: string | null;
	sold_to?: string | null;
	currency?: string | null;
	primary_image_hash?: string | null;
	primaryImageHash?: string | null;
	image_hashes?: string[] | null;
	custom_attributes?: Record<string, unknown> | null;
	inventory?: {
		sku?: string | null;
		status?: string | null;
		sell_price?: number | null;
		sold_price?: number | null;
		sold_date?: string | null;
		sold_to?: string | null;
		currency?: string | null;
		custom_attributes?: Record<string, unknown> | null;
	} | null;
}

export interface OcfPagesInput {
	about?: {
		headline?: string | null;
		bodyMarkdown?: string | null;
		markdown?: string | null;
	} | null;
	contact?: {
		headline?: string | null;
		bodyMarkdown?: string | null;
		markdown?: string | null;
		publicEmail?: string | null;
		locationSummary?: string | null;
	} | null;
	terms?: {
		headline?: string | null;
		termsMarkdown?: string | null;
		markdown?: string | null;
		shippingAndReturnsMarkdown?: string | null;
	} | null;
}

export interface OcfMigrationPayload {
	format?: string | null;
	source?: string | null;
	version?: string | null;
	customers?: OcfCustomerInput[] | null;
	orders?: OcfOrderInput[] | null;
	items?: OcfCatalogItemInput[] | null;
	pages?: OcfPagesInput | null;
}

export function deterministicHash(seed: string): string {
	return createHash('sha256').update(seed).digest('hex').slice(0, 12);
}

export function isSupportedOcfPayload(payload: unknown): payload is OcfMigrationPayload {
	if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
		return false;
	}
	const obj = payload as Record<string, unknown>;
	if (typeof obj.format === 'string' && obj.format.trim() !== '') {
		const fmt = obj.format.trim();
		return fmt === 'omnix_common_v1' || fmt === 'omnix_catalog_v1';
	}
	return (
		obj.source === 'Omnix BackOffice Migration' ||
		Array.isArray(obj.customers) ||
		Array.isArray(obj.orders) ||
		Array.isArray(obj.items) ||
		(obj.pages !== null && typeof obj.pages === 'object')
	);
}

export function normalizeSku(sku?: string | null): string {
	return (sku ?? '').trim().toLowerCase();
}

export function extractPrimaryImageHashFromItemJson(itemJson: string): string | null {
	try {
		const parsed = JSON.parse(itemJson) as {
			primaryImageHash?: string | null;
			imageHashes?: Array<{ hash?: string | null }>;
			images?: Array<{ hash?: string | null }>;
		};
		return (
			parsed.primaryImageHash ??
			parsed.imageHashes?.[0]?.hash ??
			parsed.images?.[0]?.hash ??
			null
		);
	} catch {
		return null;
	}
}

export function buildOcfItemTitle(item: OcfCatalogItemInput): string {
	const direct = (item.title ?? '').trim();
	if (direct) return direct;
	const parts = [
		item.country?.trim(),
		(item.denomination ?? item.face_value)?.toString().trim(),
		item.year !== undefined && item.year !== null ? String(item.year).trim() : ''
	].filter(Boolean);
	return parts.join(' ') || (item.sku ? `Item ${item.sku}` : 'Archived Item');
}

export function buildFromSoldItems(
	items: OcfCatalogItemInput[],
	nowIso: string
): {
	customers: OcfCustomerInput[];
	orders: OcfOrderInput[];
} {
	const ordersByRef = new Map<string, OcfOrderInput>();
	const customersByEmail = new Map<string, OcfCustomerInput>();

	for (const rawItem of items) {
		const inv = rawItem.inventory ?? undefined;
		const status = String(inv?.status ?? rawItem.status ?? '')
			.trim()
			.toUpperCase();
		if (status !== 'SOLD') continue;

		const attrs = {
			...(rawItem.custom_attributes ?? {}),
			...(inv?.custom_attributes ?? {})
		};
		const sku = (inv?.sku ?? rawItem.sku ?? '').toString().trim();
		const orderIdRaw = attrs['order_id'];
		const orderRef =
			orderIdRaw !== undefined && orderIdRaw !== null && String(orderIdRaw).trim() !== ''
				? `ORD-${String(orderIdRaw).trim()}`
				: `SOLD-${sku || deterministicHash(JSON.stringify(rawItem))}`;

		const buyerName = String(inv?.sold_to ?? rawItem.sold_to ?? attrs['buyer'] ?? '').trim();
		const buyerEmail = String(attrs['email'] ?? '')
			.trim()
			.toLowerCase();
		const soldPrice =
			Number(inv?.sold_price ?? rawItem.sold_price ?? inv?.sell_price ?? rawItem.sell_price ?? 0) || 0;
		const soldDate = String(inv?.sold_date ?? rawItem.sold_date ?? nowIso).trim() || nowIso;
		const currency = String(inv?.currency ?? rawItem.currency ?? 'GBP')
			.trim()
			.toUpperCase();

		if (buyerEmail) {
			const existingCust = customersByEmail.get(buyerEmail);
			if (existingCust) {
				existingCust.totalSpend = Number(existingCust.totalSpend ?? 0) + soldPrice;
			} else {
				customersByEmail.set(buyerEmail, {
					id: `cust_ocf_${deterministicHash(buyerEmail)}`,
					name: buyerName || buyerEmail,
					email: buyerEmail,
					invoiceApproved: true,
					orderCount: 0,
					totalSpend: soldPrice
				});
			}
		}

		let order = ordersByRef.get(orderRef);
		if (!order) {
			order = {
				id: `ord_ocf_${deterministicHash(orderRef)}`,
				orderNumber: orderRef,
				orderReference: orderRef,
				status: 'DISPATCHED',
				customerName: buyerName || 'Legacy Buyer',
				customerEmail: buyerEmail,
				orderDate: soldDate,
				currency,
				totalAmount: 0,
				items: []
			};
			ordersByRef.set(orderRef, order);
		}
		order.items!.push({
			inventoryItemId: rawItem.inventoryItemId ?? rawItem.id ?? null,
			sku: sku || null,
			title: buildOcfItemTitle(rawItem),
			soldPrice,
			price: soldPrice,
			currency,
			primaryImageHash:
				rawItem.primary_image_hash ?? rawItem.primaryImageHash ?? rawItem.image_hashes?.[0] ?? null
		});
		order.totalAmount = Number((Number(order.totalAmount ?? 0) + soldPrice).toFixed(2));
	}

	const ordersList = Array.from(ordersByRef.values());
	for (const ord of ordersList) {
		const email = (ord.customerEmail ?? '').trim().toLowerCase();
		const cust = email ? customersByEmail.get(email) : undefined;
		if (cust) {
			cust.orderCount = (cust.orderCount ?? 0) + 1;
		}
	}

	return {
		customers: Array.from(customersByEmail.values()),
		orders: ordersList
	};
}

export function normalizeOrderStatus(rawStatus?: string | null): string {
	const upper = (rawStatus ?? '').trim().toUpperCase();
	if (!upper || upper === 'COMPLETED') return 'DISPATCHED';
	return upper;
}

export function resolveShippingAddressJson(ord: OcfOrderInput): string {
	if (typeof ord.shippingAddressJson === 'string' && ord.shippingAddressJson.trim() !== '') {
		return ord.shippingAddressJson;
	}
	if (ord.shippingAddress && typeof ord.shippingAddress === 'object') {
		return JSON.stringify(ord.shippingAddress);
	}
	return '{}';
}
