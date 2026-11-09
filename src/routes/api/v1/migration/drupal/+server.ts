import { json, type RequestHandler } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { verifyBearerToken } from '$lib/server/auth/apiAuth';
import { getDb } from '$lib/server/db';
import { customers, orderItems, orders } from '$lib/server/db/schema';
import { notifyBackofficeSync } from '$lib/server/syncStream';
import { createUlid } from '$lib/server/utils/ulid';
import { formatNumismaticTitle } from '$lib/utils/numismatics';

interface DrupalCustomerEntry {
	id?: string;
	name: string;
	email: string;
	orderCount?: number;
	totalSpend?: number;
}

interface DrupalOrderItemEntry {
	referenceItemId?: string;
	sku?: string;
	drupalNid?: number;
	title: string;
	country?: string;
	denomination?: string;
	issueYear?: number;
	conditionGrade?: string;
	soldPrice: number;
	currency?: string;
}

interface DrupalOrderEntry {
	orderId: number | string;
	orderReference: string;
	status?: string;
	customerName: string;
	customerEmail: string;
	orderDate: string;
	currency?: string;
	totalAmount: number;
	itemCount?: number;
	items: DrupalOrderItemEntry[];
}

interface DrupalArchivePayload {
	source?: string;
	version?: string;
	customers?: DrupalCustomerEntry[];
	orders?: DrupalOrderEntry[];
}

export const POST: RequestHandler = async ({ request, platform }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	let payload: DrupalArchivePayload;
	try {
		payload = await request.json();
	} catch {
		return json({ error: 'Bad Request', message: 'Invalid JSON payload' }, { status: 400 });
	}

	const db = getDb();
	const nowIso = new Date().toISOString();

	const inputCustomers = Array.isArray(payload.customers) ? payload.customers : [];
	const inputOrders = Array.isArray(payload.orders) ? payload.orders : [];

	const emailToCustomerId = new Map<string, string>();
	let importedCustomers = 0;
	let importedOrders = 0;
	let importedItems = 0;

	// 1. Upsert Customers
	for (const cust of inputCustomers) {
		const email = (cust.email || '').trim().toLowerCase();
		if (!email) continue;
		const name = (cust.name || email.split('@')[0]).trim();
		const autoApproveInvoice = (cust.orderCount ?? 1) >= 1;

		const existing = db.select().from(customers).where(eq(customers.email, email)).get();
		if (existing) {
			emailToCustomerId.set(email, existing.id);
			if (autoApproveInvoice && !existing.invoiceApproved) {
				db.update(customers)
					.set({
						invoiceApproved: true,
						updatedAt: nowIso
					})
					.where(eq(customers.id, existing.id))
					.run();
			}
		} else {
			const customerId = cust.id?.trim() || `cust_${createUlid().toLowerCase()}`;
			db.insert(customers)
				.values({
					id: customerId,
					email,
					passwordHash: 'LEGACY_UNCLAIMED',
					name,
					phone: null,
					emailVerified: false,
					status: 'ACTIVE',
					invoiceRequested: false,
					invoiceRequestedAt: null,
					invoiceApproved: autoApproveInvoice,
					abandonedLocksCount: 0,
					lastAbandonedLockAt: null,
					notes: 'Migrated from Drupal Archive (Unclaimed)',
					createdAt: nowIso,
					updatedAt: nowIso
				})
				.run();
			emailToCustomerId.set(email, customerId);
			importedCustomers++;
		}
	}

	// 2. Upsert Historical Orders & Line Items
	for (const ord of inputOrders) {
		const orderNumber = (ord.orderReference || `ORD-${ord.orderId}`).trim();
		if (!orderNumber) continue;

		const email = (ord.customerEmail || '').trim().toLowerCase();
		const customerName = (ord.customerName || 'Archived Customer').trim();
		let customerId = emailToCustomerId.get(email);

		if (!customerId && email) {
			const existingCust = db.select().from(customers).where(eq(customers.email, email)).get();
			if (existingCust) {
				customerId = existingCust.id;
			} else {
				customerId = `cust_${createUlid().toLowerCase()}`;
				db.insert(customers)
					.values({
						id: customerId,
						email,
						passwordHash: 'LEGACY_UNCLAIMED',
						name: customerName,
						phone: null,
						emailVerified: false,
						status: 'ACTIVE',
						invoiceRequested: false,
						invoiceRequestedAt: null,
						invoiceApproved: true,
						abandonedLocksCount: 0,
						lastAbandonedLockAt: null,
						notes: 'Migrated from Drupal Archive (Unclaimed)',
						createdAt: nowIso,
						updatedAt: nowIso
					})
					.run();
				importedCustomers++;
			}
			emailToCustomerId.set(email, customerId);
		}

		const resolvedCustomerId = customerId || 'cust_legacy_unknown';
		const orderDateIso = ord.orderDate
			? ord.orderDate.includes('T')
				? ord.orderDate
				: `${ord.orderDate}T12:00:00Z`
			: nowIso;

		const lineItems = Array.isArray(ord.items) ? ord.items : [];
		const itemsSubtotal = Number(
			lineItems.reduce((acc, item) => acc + (Number(item.soldPrice) || 0), 0).toFixed(2)
		);
		const totalAmount = Number((Number(ord.totalAmount) || itemsSubtotal).toFixed(2));
		const shippingAmount = Number(Math.max(0, totalAmount - itemsSubtotal).toFixed(2));

		const existingOrder = db
			.select()
			.from(orders)
			.where(eq(orders.orderNumber, orderNumber))
			.get();

		const orderRowId = existingOrder ? existingOrder.id : `ord_drupal_${ord.orderId || createUlid()}`;

		if (!existingOrder) {
			db.insert(orders)
				.values({
					id: orderRowId,
					orderNumber,
					customerId: resolvedCustomerId,
					customerEmail: email,
					customerName,
					status: 'DISPATCHED',
					paymentMethod: 'INVOICE',
					paymentReference: orderNumber,
					subtotalAmount: itemsSubtotal,
					shippingOptionId: 'drupal_archive',
					shippingLabel: 'Historical Postage',
					shippingAmount,
					totalAmount,
					currency: ord.currency || 'GBP',
					shippingAddressJson: JSON.stringify({
						recipientName: customerName,
						note: 'Historical Drupal Order'
					}),
					customerNote: 'Imported from Drupal Historical Archive',
					invoiceSentAt: orderDateIso,
					paidAt: orderDateIso,
					dispatchedAt: orderDateIso,
					trackingNumber: null,
					expiresAt: null,
					createdAt: orderDateIso,
					updatedAt: orderDateIso
				})
				.run();

			for (let idx = 0; idx < lineItems.length; idx++) {
				const li = lineItems[idx];
				const gradeSuffix = li.conditionGrade ? ` (${li.conditionGrade})` : '';
				const rawTitle = `${li.title}${gradeSuffix}`;
				const formattedTitle = formatNumismaticTitle(rawTitle, li.country) || rawTitle;
				db.insert(orderItems)
					.values({
						id: `${orderRowId}_item_${idx + 1}`,
						orderId: orderRowId,
						inventoryItemId: li.referenceItemId || `drupal_${li.drupalNid || idx}`,
						listingId: null,
						sku: li.sku ? String(li.sku) : null,
						title: formattedTitle,
						price: Number(li.soldPrice) || 0,
						currency: li.currency || ord.currency || 'GBP',
						primaryImageHash: null
					})
					.run();
				importedItems++;
			}

			importedOrders++;
		}
	}

	notifyBackofficeSync('CUSTOMER_UPDATED');

	return json({
		status: 'IMPORTED',
		importedCustomers,
		importedOrders,
		importedItems
	});
};
