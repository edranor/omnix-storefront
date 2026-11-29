// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { ensureDefaultStorefrontConfig } from '$lib/server/db';
import * as schema from '$lib/server/db/schema';
import {
	customerAddresses,
	customers,
	listings,
	orderItems,
	orders,
	storefrontConfig
} from '$lib/server/db/schema';
import {
	buildFromSoldItems,
	buildOcfItemTitle,
	deterministicHash,
	extractPrimaryImageHashFromItemJson,
	normalizeOrderStatus,
	normalizeSku,
	resolveShippingAddressJson,
	type OcfMigrationPayload
} from './ocfNormalizer';

interface IndexedOcfItem {
	sku: string;
	title: string;
	primaryImageHash: string | null;
}

interface IndexedListing {
	id: string;
	inventoryItemId: string;
	sku: string | null;
	primaryImageHash: string | null;
}

export interface OcfImportSummary {
	importedCustomers: number;
	importedOrders: number;
	importedItems: number;
	updatedPages: boolean;
}

export function importOcfPayload(
	db: BetterSQLite3Database<typeof schema>,
	payload: OcfMigrationPayload,
	now = new Date().toISOString()
): OcfImportSummary {
	const allListings = db
		.select({
			id: listings.id,
			inventoryItemId: listings.inventoryItemId,
			sku: listings.sku,
			itemJson: listings.itemJson
		})
		.from(listings)
		.all();

	const listingBySku = new Map<string, IndexedListing>();
	for (const row of allListings) {
		const key = normalizeSku(row.sku);
		if (key && !listingBySku.has(key)) {
			listingBySku.set(key, {
				id: row.id,
				inventoryItemId: row.inventoryItemId,
				sku: row.sku,
				primaryImageHash: extractPrimaryImageHashFromItemJson(row.itemJson)
			});
		}
	}

	const ocfItemBySku = new Map<string, IndexedOcfItem>();
	const rawItems = Array.isArray(payload.items) ? payload.items : [];
	for (const item of rawItems) {
		const sku = (item.sku ?? item.inventory?.sku ?? '').toString().trim();
		const norm = normalizeSku(sku);
		if (norm && !ocfItemBySku.has(norm)) {
			ocfItemBySku.set(norm, {
				sku,
				title: buildOcfItemTitle(item),
				primaryImageHash:
					item.primary_image_hash ?? item.primaryImageHash ?? item.image_hashes?.[0] ?? null
			});
		}
	}

	const hasExplicitBackoffice =
		(Array.isArray(payload.customers) && payload.customers.length > 0) ||
		(Array.isArray(payload.orders) && payload.orders.length > 0);
	const soldFallback = !hasExplicitBackoffice && rawItems.length > 0 ? buildFromSoldItems(rawItems, now) : null;

	const inputCustomers = hasExplicitBackoffice ? (payload.customers ?? []) : (soldFallback?.customers ?? []);
	const inputOrders = hasExplicitBackoffice ? (payload.orders ?? []) : (soldFallback?.orders ?? []);

	let importedCustomers = 0;
	let importedOrders = 0;
	let importedItems = 0;
	let updatedPages = false;

	if (payload.pages && typeof payload.pages === 'object') {
		ensureDefaultStorefrontConfig(db);
	}

	const customerIdByEmail = new Map<string, string>();
	for (const existing of db.select({ id: customers.id, email: customers.email }).from(customers).all()) {
		customerIdByEmail.set(existing.email.trim().toLowerCase(), existing.id);
	}

	db.transaction((tx) => {
		for (const c of inputCustomers) {
			const email = (c.email ?? '').trim().toLowerCase();
			if (!email) continue;

			const existingCustomer = tx.select().from(customers).where(eq(customers.email, email)).get();
			const customerId = existingCustomer?.id ?? c.id?.trim() ?? `cust_ocf_${deterministicHash(email)}`;
			const totalSpend = Number(c.totalSpent ?? c.totalSpend ?? 0) || 0;
			const orderCount = Number(c.orderCount ?? 0) || 0;
			const resolvedNotes =
				c.notes !== undefined && c.notes !== null
					? c.notes
					: `Migrated customer account — ${orderCount} prior order(s), total spend £${totalSpend.toFixed(2)}`;
			const resolvedInvoiceApproved =
				c.invoiceApproved !== undefined && c.invoiceApproved !== null ? Boolean(c.invoiceApproved) : true;

			if (existingCustomer) {
				tx.update(customers)
					.set({
						name: c.name?.trim() || existingCustomer.name,
						phone: c.phone !== undefined ? c.phone : existingCustomer.phone,
						notes: resolvedNotes,
						invoiceApproved: resolvedInvoiceApproved,
						updatedAt: c.updatedAt?.trim() || existingCustomer.updatedAt || now
					})
					.where(eq(customers.id, existingCustomer.id))
					.run();
			} else {
				tx.insert(customers)
					.values({
						id: customerId,
						email,
						passwordHash: 'LEGACY_UNCLAIMED',
						name: c.name?.trim() || email,
						phone: c.phone ?? null,
						emailVerified: Boolean(c.emailVerified ?? false),
						status: c.status?.trim() || 'ACTIVE',
						invoiceRequested: Boolean(c.invoiceRequested ?? false),
						invoiceApproved: resolvedInvoiceApproved,
						notes: resolvedNotes,
						createdAt: c.createdAt?.trim() || now,
						updatedAt: c.updatedAt?.trim() || now
					})
					.run();
				importedCustomers++;
			}

			customerIdByEmail.set(email, customerId);

			const addresses = Array.isArray(c.addresses) ? c.addresses : [];
			for (let aIdx = 0; aIdx < addresses.length; aIdx++) {
				const addr = addresses[aIdx];
				const line1 = (addr.line1 ?? '').trim();
				const city = (addr.city ?? '').trim();
				const postcode = (addr.postcode ?? '').trim();
				if (!line1 && !postcode) continue;

				const addrId =
					addr.id?.trim() ||
					`addr_ocf_${deterministicHash(`${customerId}|${aIdx}|${line1}|${postcode}`)}`;
				const existingAddr = tx
					.select({ id: customerAddresses.id })
					.from(customerAddresses)
					.where(eq(customerAddresses.id, addrId))
					.get();
				const values = {
					id: addrId,
					customerId,
					label: addr.label?.trim() || 'Home',
					recipientName: (addr.recipientName ?? addr.recipient_name)?.trim() || c.name?.trim() || email,
					line1: line1 || 'Address on file',
					line2: addr.line2 ?? null,
					city: city || 'Unknown',
					county: addr.county ?? null,
					postcode: postcode || 'N/A',
					countryCode: (addr.countryCode ?? addr.country_code)?.trim() || 'GB',
					countryName: (addr.countryName ?? addr.country_name)?.trim() || 'United Kingdom',
					isDefault: Boolean(addr.isDefault ?? addr.is_default ?? aIdx === 0),
					createdAt: now,
					updatedAt: now
				};
				if (existingAddr) {
					tx.update(customerAddresses)
						.set({
							label: values.label,
							recipientName: values.recipientName,
							line1: values.line1,
							line2: values.line2,
							city: values.city,
							county: values.county,
							postcode: values.postcode,
							countryCode: values.countryCode,
							countryName: values.countryName,
							isDefault: values.isDefault,
							updatedAt: now
						})
						.where(eq(customerAddresses.id, addrId))
						.run();
				} else {
					tx.insert(customerAddresses).values(values).run();
				}
			}
		}

		for (let oIdx = 0; oIdx < inputOrders.length; oIdx++) {
			const ord = inputOrders[oIdx];
			const orderNumber =
				ord.orderNumber?.trim() ||
				ord.orderReference?.trim() ||
				(ord.orderId !== undefined && ord.orderId !== null && String(ord.orderId).trim() !== ''
					? `ORD-${ord.orderId}`
					: `ORD-OCF-${oIdx + 1}`);

			const candidateOrderId = ord.id?.trim() || '';
			const existingByNumber = tx
				.select()
				.from(orders)
				.where(eq(orders.orderNumber, orderNumber))
				.get();
			const existingById =
				!existingByNumber && candidateOrderId
					? tx.select().from(orders).where(eq(orders.id, candidateOrderId)).get()
					: undefined;
			const existingOrder = existingByNumber ?? existingById;

			const customerEmail = (ord.customerEmail ?? '').trim().toLowerCase();
			const customerId =
				(customerEmail ? customerIdByEmail.get(customerEmail) : undefined) ||
				ord.customerId?.trim() ||
				'cust_legacy_unassigned';
			const lineItems = Array.isArray(ord.items) ? ord.items : [];
			const itemSubtotal = lineItems.reduce(
				(sum, li) => sum + (Number(li.price ?? li.soldPrice ?? 0) || 0),
				0
			);
			const subtotalAmount =
				ord.subtotalAmount !== undefined && ord.subtotalAmount !== null
					? Number(ord.subtotalAmount) || 0
					: itemSubtotal;
			const shippingAmount = Number(ord.shippingAmount ?? 0) || 0;
			const taxAmount = Number(ord.taxAmount ?? 0) || 0;
			const totalAmount =
				ord.totalAmount !== undefined && ord.totalAmount !== null
					? Number(ord.totalAmount) || 0
					: subtotalAmount + shippingAmount + taxAmount;
			const status = normalizeOrderStatus(ord.status);
			const orderDate = ord.createdAt?.trim() || ord.orderDate?.trim() || existingOrder?.createdAt || now;
			const orderId =
				existingOrder?.id || candidateOrderId || `ord_ocf_${deterministicHash(`${orderNumber}|${orderDate}`)}`;
			const paidAt = ord.paidAt ?? (status === 'PAID' || status === 'DISPATCHED' ? orderDate : null);
			const dispatchedAt = ord.dispatchedAt ?? (status === 'DISPATCHED' ? orderDate : null);
			const resolvedUpdatedAt = ord.updatedAt?.trim() || existingOrder?.updatedAt || orderDate;
			const orderValues = {
				orderNumber,
				customerId,
				customerEmail,
				customerName: ord.customerName?.trim() || 'Archived Customer',
				status,
				paymentMethod: ord.paymentMethod?.trim() || 'LEGACY',
				paymentReference: ord.paymentReference ?? orderNumber,
				subtotalAmount,
				shippingOptionId: ord.shippingOptionId?.trim() || 'legacy',
				shippingLabel: ord.shippingLabel?.trim() || 'Legacy Shipping',
				shippingAmount,
				taxAmount,
				taxLabel: ord.taxLabel ?? null,
				totalAmount,
				currency: ord.currency?.trim() || 'GBP',
				shippingAddressJson: resolveShippingAddressJson(ord),
				customerNote: ord.customerNote ?? null,
				paidAt,
				dispatchedAt,
				trackingNumber: ord.trackingNumber ?? null,
				createdAt: orderDate,
				updatedAt: resolvedUpdatedAt
			};

			if (existingOrder) {
				tx.update(orders).set(orderValues).where(eq(orders.id, orderId)).run();
				tx.delete(orderItems).where(eq(orderItems.orderId, orderId)).run();
			} else {
				tx.insert(orders)
					.values({
						id: orderId,
						...orderValues
					})
					.run();
				importedOrders++;
			}

			for (let idx = 0; idx < lineItems.length; idx++) {
				const li = lineItems[idx];
				const skuNorm = normalizeSku(li.sku);
				const matchedListing = skuNorm ? listingBySku.get(skuNorm) : undefined;
				const matchedOcf = skuNorm ? ocfItemBySku.get(skuNorm) : undefined;
				const inventoryItemId =
					li.inventoryItemId?.trim() ||
					matchedListing?.inventoryItemId ||
					li.referenceItemId?.trim() ||
					`legacy_${li.sku || li.drupalNid || idx}`;
				const listingId = li.listingId?.trim() || matchedListing?.id || null;
				const title = li.title?.trim() || matchedOcf?.title || 'Archived Item';
				const price = Number(li.price ?? li.soldPrice ?? 0) || 0;
				const primaryImageHash =
					li.primaryImageHash ||
					li.primary_image_hash ||
					matchedListing?.primaryImageHash ||
					matchedOcf?.primaryImageHash ||
					null;
				const itemId = li.id?.trim() || `oi_${deterministicHash(`${orderId}|${idx}|${inventoryItemId}`)}`;
				const itemValues = {
					id: itemId,
					orderId,
					inventoryItemId,
					listingId,
					sku: li.sku ?? null,
					title,
					price,
					currency: li.currency?.trim() || ord.currency?.trim() || 'GBP',
					primaryImageHash
				};

				tx.insert(orderItems)
					.values(itemValues)
					.onConflictDoUpdate({
						target: orderItems.id,
						set: itemValues
					})
					.run();
				if (!existingOrder) {
					importedItems++;
				}
			}
		}

		if (payload.pages && typeof payload.pages === 'object') {
			const configUpdates: Record<string, unknown> = {};
			const about = payload.pages.about;
			if (about) {
				if (about.headline?.trim()) configUpdates.aboutHeadline = about.headline.trim();
				const aboutMd = (about.bodyMarkdown ?? about.markdown)?.trim();
				if (aboutMd) configUpdates.aboutMarkdown = aboutMd;
			}
			const contact = payload.pages.contact;
			if (contact) {
				if (contact.headline?.trim()) configUpdates.contactHeadline = contact.headline.trim();
				const contactMd = (contact.bodyMarkdown ?? contact.markdown)?.trim();
				if (contactMd) configUpdates.contactMarkdown = contactMd;
				if (contact.publicEmail?.trim()) configUpdates.publicEmail = contact.publicEmail.trim();
				if (contact.locationSummary?.trim()) {
					configUpdates.locationSummary = contact.locationSummary.trim();
				}
			}
			const terms = payload.pages.terms;
			if (terms) {
				if (terms.headline?.trim()) configUpdates.termsHeadline = terms.headline.trim();
				const termsMd = (terms.termsMarkdown ?? terms.markdown)?.trim();
				if (termsMd) configUpdates.termsMarkdown = termsMd;
				if (terms.shippingAndReturnsMarkdown?.trim()) {
					configUpdates.shippingReturnsMarkdown = terms.shippingAndReturnsMarkdown.trim();
				}
			}
			if (Object.keys(configUpdates).length > 0) {
				configUpdates.updatedAt = now;
				tx.update(storefrontConfig).set(configUpdates).where(eq(storefrontConfig.id, 1)).run();
				updatedPages = true;
			}
		}
	});

	return {
		importedCustomers,
		importedOrders,
		importedItems,
		updatedPages
	};
}
