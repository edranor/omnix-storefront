import { and, eq, or } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { releaseListingIfNoOtherActiveOrder } from '$lib/server/auth/customerAuth';
import type { StorefrontConfigPayload } from '$lib/server/db';
import * as schema from '$lib/server/db/schema';
import { listings, orderItems, orders, syncEvents } from '$lib/server/db/schema';
import { generateOrderNumber } from '$lib/server/invoicing';
import { pluginRegistry } from '$lib/server/plugins/PluginRegistry';
import { createUlid } from '$lib/server/utils/ulid';
import { formatNumismaticTitle } from '$lib/utils/numismatics';

export class OrderNotFoundError extends Error {
	readonly status = 404;
	constructor(message: string) {
		super(message);
		this.name = 'OrderNotFoundError';
	}
}

export class OrderConflictError extends Error {
	readonly status = 409;
	constructor(message: string) {
		super(message);
		this.name = 'OrderConflictError';
	}
}

export class OrderValidationError extends Error {
	readonly status = 400;
	constructor(message: string) {
		super(message);
		this.name = 'OrderValidationError';
	}
}

export interface ResolvedOrderListing {
	listingId: string;
	inventoryItemId: string;
	sku: string | null;
	title: string;
	price: number;
	currency: string;
	primaryImageHash: string | null;
}

export interface OrderPricingAddress {
	countryCode: string;
	countryName: string;
	postcode: string;
}

export interface CalculatedOrderPricing {
	subtotalAmount: number;
	shippingOptionId: string;
	shippingLabel: string;
	shippingAmount: number;
	taxAmount: number;
	taxLabel: string;
	totalAmount: number;
	currency: string;
}

export interface CreateOrderSyncEventInput {
	eventId: string;
	type: string;
	inventoryItemId: string | null;
	externalListingId: string | null;
	payloadJson: string;
}

export interface CreateOrderAtomicallyParams {
	orderId: string;
	orderNumber?: string;
	customerId: string;
	customerEmail: string;
	customerName: string;
	orderStatus: 'CHECKOUT_LOCK' | 'AWAITING_PAYMENT';
	paymentMethod: string;
	resolvedListings: ResolvedOrderListing[];
	subtotalAmount: number;
	shippingOptionId: string;
	shippingLabel: string;
	shippingAmount: number;
	taxAmount: number;
	taxLabel: string;
	totalAmount: number;
	currency: string;
	shippingAddressJson: string;
	customerNote: string | null;
	invoiceSentAt: string | null;
	expiresAt: string | null;
	nowIso: string;
	skipListingReservation?: boolean;
	releaseCustomerCheckoutLocks?: boolean;
	syncEvent?: CreateOrderSyncEventInput | ((orderNumber: string) => CreateOrderSyncEventInput);
}

/**
 * Resolves listing rows by inventoryItemId or listing id, verifies all are ACTIVE
 * (or optionally held solely by the same customer's CHECKOUT_LOCK),
 * and computes the authoritative subtotal from database prices.
 */
export function resolveAndValidateActiveListings(
	db: BetterSQLite3Database<typeof schema>,
	rawItemIds: string[],
	options?: { allowReservedByCustomerId?: string }
): { resolvedListings: ResolvedOrderListing[]; subtotalAmount: number; currency: string } {
	const resolvedListings: ResolvedOrderListing[] = [];
	let subtotalAmount = 0;

	for (const targetId of rawItemIds) {
		const row = db
			.select()
			.from(listings)
			.where(or(eq(listings.inventoryItemId, targetId), eq(listings.id, targetId)))
			.get();

		if (!row) {
			throw new OrderNotFoundError(`Listing "${targetId}" is no longer available.`);
		}

		let isOwnCheckoutLock = false;
		if (row.status === 'RESERVED' && options?.allowReservedByCustomerId) {
			const holdingOrders = db
				.select({
					customerId: orders.customerId,
					status: orders.status
				})
				.from(orderItems)
				.innerJoin(orders, eq(orderItems.orderId, orders.id))
				.where(
					and(
						eq(orderItems.inventoryItemId, row.inventoryItemId),
						or(
							eq(orders.status, 'CHECKOUT_LOCK'),
							eq(orders.status, 'AWAITING_PAYMENT'),
							eq(orders.status, 'PAID'),
							eq(orders.status, 'DISPATCHED')
						)
					)
				)
				.all();

			isOwnCheckoutLock =
				holdingOrders.length > 0 &&
				holdingOrders.every(
					(o) => o.customerId === options.allowReservedByCustomerId && o.status === 'CHECKOUT_LOCK'
				);
		}

		if (row.status !== 'ACTIVE' && !isOwnCheckoutLock) {
			const msg =
				row.status === 'SOLD'
					? 'One or more items in your basket have already been sold.'
					: row.status === 'RESERVED'
						? 'One or more items in your basket are currently reserved by another user.'
						: 'One or more items in your basket are no longer available.';
			throw new OrderConflictError(msg);
		}

		let title = row.sku || row.inventoryItemId;
		let primaryImageHash: string | null = null;
		try {
			const parsedItem = JSON.parse(row.itemJson);
			if (parsedItem.title) title = formatNumismaticTitle(parsedItem.title) || parsedItem.title;
			if (Array.isArray(parsedItem.imageHashes) && parsedItem.imageHashes[0]?.hash) {
				primaryImageHash = parsedItem.imageHashes[0].hash;
			}
		} catch {}

		const price = Number(row.askingPrice);
		resolvedListings.push({
			listingId: row.id,
			inventoryItemId: row.inventoryItemId,
			sku: row.sku ?? null,
			title,
			price,
			currency: row.currency || 'GBP',
			primaryImageHash
		});
		subtotalAmount += price;
	}

	return {
		resolvedListings,
		subtotalAmount: Number(subtotalAmount.toFixed(2)),
		currency: resolvedListings[0]?.currency || 'GBP'
	};
}

/**
 * Enforces minimum bundle value and calculates authoritative shipping and tax
 * via the active ShippingPlugin and TaxPlugin.
 */
export async function calculateOrderPricing(
	db: BetterSQLite3Database<typeof schema>,
	config: StorefrontConfigPayload,
	params: {
		resolvedListings: ResolvedOrderListing[];
		subtotalAmount: number;
		currency: string;
		shippingAddress: OrderPricingAddress;
		requestedShippingOptionId?: string;
		requireValidShippingOption?: boolean;
	}
): Promise<CalculatedOrderPricing> {
	const {
		resolvedListings,
		subtotalAmount,
		currency,
		shippingAddress,
		requestedShippingOptionId,
		requireValidShippingOption = true
	} = params;

	const { plugin: shippingPlugin, config: shippingPluginConfig } =
		pluginRegistry.getActiveShippingPlugin(db);
	const minBundleValue = shippingPlugin.getMinimumBundleValue(shippingPluginConfig);
	if (minBundleValue > 0 && subtotalAmount + 0.001 < minBundleValue) {
		throw new OrderValidationError(
			`Basket subtotal (£${subtotalAmount.toFixed(2)}) is below the minimum order value of £${minBundleValue.toFixed(2)}.`
		);
	}

	const shippingOptions = await shippingPlugin.getShippingOptions(
		{
			items: resolvedListings.map((l) => ({
				inventoryItemId: l.inventoryItemId,
				price: l.price
			})),
			subtotal: subtotalAmount,
			shippingAddress,
			currency
		},
		shippingPluginConfig
	);

	const requestedOptId = (requestedShippingOptionId || '').trim();
	let matchedShipping = requestedOptId
		? shippingOptions.find((o) => o.id === requestedOptId || o.label === requestedOptId)
		: shippingOptions[0] || {
				id: 'uk_1st',
				label: 'Royal Mail 1st Class (UK only)',
				amount: config.shippingRates.ukRate ?? 1.25
			};

	if (requestedOptId && !matchedShipping) {
		if (requireValidShippingOption) {
			throw new OrderValidationError('Selected shipping option is not valid for the destination country.');
		}
		const fallbackOpt = config.shippingRates.options.find(
			(o) => o.id === requestedOptId || o.label === requestedOptId
		);
		matchedShipping = fallbackOpt || shippingOptions[0];
	}

	if (!matchedShipping) {
		matchedShipping = {
			id: 'row',
			label: 'Royal Mail (Rest of the World)',
			amount: config.shippingRates.restOfWorldRate ?? 6.0
		};
	}

	const shippingAmount = Number(matchedShipping.amount.toFixed(2));

	const { plugin: taxPlugin, config: taxPluginConfig } = pluginRegistry.getActiveTaxPlugin(db);
	const taxResult = await taxPlugin.calculateTax(
		{
			items: resolvedListings.map((l) => ({
				inventoryItemId: l.inventoryItemId,
				sku: l.sku,
				title: l.title,
				price: l.price
			})),
			subtotal: subtotalAmount,
			shippingAmount,
			shippingAddress,
			currency
		},
		taxPluginConfig
	);

	const taxAmount = Number(taxResult.taxAmount.toFixed(2));
	const taxLabel = taxResult.taxLabel || 'Exempt';
	const totalAmount = Number((subtotalAmount + shippingAmount + taxAmount).toFixed(2));

	return {
		subtotalAmount,
		shippingOptionId: matchedShipping.id,
		shippingLabel: matchedShipping.label,
		shippingAmount,
		taxAmount,
		taxLabel,
		totalAmount,
		currency
	};
}

/**
 * Atomically re-verifies listing availability, creates the order and order_items,
 * reserves listings (unless skipped), and optionally emits a sync_event in a single transaction.
 */
export async function createOrderAtomically(
	db: BetterSQLite3Database<typeof schema>,
	params: CreateOrderAtomicallyParams
): Promise<{ orderNumber: string }> {
	const orderNumber = db.transaction((tx) => {
		if (params.releaseCustomerCheckoutLocks) {
			const existingLocks = tx
				.select()
				.from(orders)
				.where(
					and(
						eq(orders.customerId, params.customerId),
						eq(orders.status, 'CHECKOUT_LOCK')
					)
				)
				.all();

			for (const prevLock of existingLocks) {
				const prevItems = tx
					.select()
					.from(orderItems)
					.where(eq(orderItems.orderId, prevLock.id))
					.all();
				for (const pi of prevItems) {
					releaseListingIfNoOtherActiveOrder(tx, pi.inventoryItemId, prevLock.id, params.nowIso);
				}
				tx.update(orders)
					.set({ status: 'CANCELLED', updatedAt: params.nowIso })
					.where(eq(orders.id, prevLock.id))
					.run();
			}
		}

		for (const item of params.resolvedListings) {
			const current = tx
				.select()
				.from(listings)
				.where(eq(listings.id, item.listingId))
				.get();
			if (!current || current.status !== 'ACTIVE') {
				throw new OrderConflictError(
					'One or more items in your basket have just been reserved or purchased by another user.'
				);
			}
		}

		const resolvedOrderNumber = params.orderNumber ?? generateOrderNumber(tx);

		tx.insert(orders)
			.values({
				id: params.orderId,
				orderNumber: resolvedOrderNumber,
				customerId: params.customerId,
				customerEmail: params.customerEmail,
				customerName: params.customerName,
				status: params.orderStatus,
				paymentMethod: params.paymentMethod,
				paymentReference: null,
				subtotalAmount: params.subtotalAmount,
				shippingOptionId: params.shippingOptionId,
				shippingLabel: params.shippingLabel,
				shippingAmount: params.shippingAmount,
				taxAmount: params.taxAmount,
				taxLabel: params.taxLabel,
				totalAmount: params.totalAmount,
				currency: params.currency,
				shippingAddressJson: params.shippingAddressJson,
				customerNote: params.customerNote,
				invoiceSentAt: params.invoiceSentAt,
				paidAt: null,
				dispatchedAt: null,
				trackingNumber: null,
				expiresAt: params.expiresAt,
				createdAt: params.nowIso,
				updatedAt: params.nowIso
			})
			.run();

		for (const item of params.resolvedListings) {
			tx.insert(orderItems)
				.values({
					id: `ori_${createUlid()}`,
					orderId: params.orderId,
					inventoryItemId: item.inventoryItemId,
					listingId: item.listingId,
					sku: item.sku,
					title: item.title,
					price: item.price,
					currency: item.currency,
					primaryImageHash: item.primaryImageHash
				})
				.run();

			if (!params.skipListingReservation) {
				tx.update(listings)
					.set({ status: 'RESERVED', updatedAt: params.nowIso })
					.where(eq(listings.id, item.listingId))
					.run();
			}
		}

		if (params.syncEvent) {
			const resolvedSyncEvent =
				typeof params.syncEvent === 'function'
					? params.syncEvent(resolvedOrderNumber)
					: params.syncEvent;
			tx.insert(syncEvents)
				.values({
					eventId: resolvedSyncEvent.eventId,
					timestamp: params.nowIso,
					type: resolvedSyncEvent.type,
					inventoryItemId: resolvedSyncEvent.inventoryItemId,
					channel: 'showcase',
					externalListingId: resolvedSyncEvent.externalListingId,
					payloadJson: resolvedSyncEvent.payloadJson,
					acknowledgedAt: null
				})
				.run();
		}

		return resolvedOrderNumber;
	});

	return { orderNumber };
}
