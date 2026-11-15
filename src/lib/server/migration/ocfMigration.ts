import { createHash } from 'node:crypto';
import { json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { verifyBearerToken } from '$lib/server/auth/apiAuth';
import { ensureDefaultStorefrontConfig, getDb } from '$lib/server/db';
import { invalidateSlowMetricsCache } from '$lib/server/metrics';
import { notifyBackofficeSync } from '$lib/server/syncStream';
import {
	customerAddresses,
	customers,
	listings,
	orderItems,
	orders,
	storefrontConfig
} from '$lib/server/db/schema';

interface OcfAddressInput {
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

interface OcfCustomerInput {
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

interface OcfOrderItemInput {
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

interface OcfOrderInput {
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

interface OcfCatalogItemInput {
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

interface OcfPagesInput {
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

interface OcfMigrationPayload {
	format?: string | null;
	source?: string | null;
	version?: string | null;
	customers?: OcfCustomerInput[] | null;
	orders?: OcfOrderInput[] | null;
	items?: OcfCatalogItemInput[] | null;
	pages?: OcfPagesInput | null;
}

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

function deterministicHash(seed: string): string {
	return createHash('sha256').update(seed).digest('hex').slice(0, 12);
}

function isSupportedPayload(payload: unknown): payload is OcfMigrationPayload {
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

function normalizeSku(sku?: string | null): string {
	return (sku ?? '').trim().toLowerCase();
}

function extractPrimaryImageHashFromItemJson(itemJson: string): string | null {
	try {
		const parsed = JSON.parse(itemJson) as {
			primaryImageHash?: string | null;
			images?: Array<{ hash?: string | null }>;
		};
		return parsed.primaryImageHash ?? parsed.images?.[0]?.hash ?? null;
	} catch {
		return null;
	}
}

function buildOcfItemTitle(item: OcfCatalogItemInput): string {
	const direct = (item.title ?? '').trim();
	if (direct) return direct;
	const parts = [
		item.country?.trim(),
		(item.denomination ?? item.face_value)?.toString().trim(),
		item.year !== undefined && item.year !== null ? String(item.year).trim() : ''
	].filter(Boolean);
	return parts.join(' ') || (item.sku ? `Item ${item.sku}` : 'Archived Item');
}

function buildFromSoldItems(items: OcfCatalogItemInput[], nowIso: string): {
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
		const soldPrice = Number(inv?.sold_price ?? rawItem.sold_price ?? inv?.sell_price ?? rawItem.sell_price ?? 0) || 0;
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
			primaryImageHash: rawItem.primary_image_hash ?? rawItem.primaryImageHash ?? rawItem.image_hashes?.[0] ?? null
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

function normalizeOrderStatus(rawStatus?: string | null): string {
	const upper = (rawStatus ?? '').trim().toUpperCase();
	if (!upper || upper === 'COMPLETED') return 'DISPATCHED';
	return upper;
}

function resolveShippingAddressJson(ord: OcfOrderInput): string {
	if (typeof ord.shippingAddressJson === 'string' && ord.shippingAddressJson.trim() !== '') {
		return ord.shippingAddressJson;
	}
	if (ord.shippingAddress && typeof ord.shippingAddress === 'object') {
		return JSON.stringify(ord.shippingAddress);
	}
	return '{}';
}

export async function handleOcfMigrationPost(
	request: Request,
	platformEnv?: Record<string, unknown>
): Promise<Response> {
	const auth = verifyBearerToken(request, platformEnv);
	if (!auth.valid) {
		return auth.errorResponse!;
	}

	let parsedBody: unknown;
	try {
		parsedBody = await request.json();
	} catch {
		return json({ error: 'Invalid JSON payload' }, { status: 400 });
	}

	if (!isSupportedPayload(parsedBody)) {
		return json(
			{ error: 'Unsupported format. Expected omnix_common_v1 or omnix_catalog_v1.' },
			{ status: 400 }
		);
	}

	const payload = parsedBody;
	const db = getDb();
	const now = new Date().toISOString();

	// Index existing listings and OCF items[] by SKU for item/image correlation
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

	invalidateSlowMetricsCache();
	notifyBackofficeSync('ORDER_UPDATED');

	return json({
		status: 'IMPORTED',
		format: 'omnix_common_v1',
		importedCustomers,
		importedOrders,
		importedItems,
		updatedPages
	});
}
