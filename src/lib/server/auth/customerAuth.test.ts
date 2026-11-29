// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it } from 'vitest';
import { getDb, resetDbForTesting } from '$lib/server/db';
import {
	createCustomerSession,
	expireStaleCheckoutLocks,
	getCustomerFromSessionToken,
	hashPassword,
	issueEmailVerificationCode,
	verifyEmailCode,
	verifyPassword
} from '$lib/server/auth/customerAuth';
import { POST as registerPost } from '../../../routes/api/auth/register/+server';
import { POST as loginPost } from '../../../routes/api/auth/login/+server';
import { POST as verifyPost } from '../../../routes/api/auth/verify-email/+server';
import { POST as resendCodePost } from '../../../routes/api/auth/resend-code/+server';
import { POST as forgotPasswordPost } from '../../../routes/api/auth/forgot-password/+server';
import { POST as resetPasswordPost } from '../../../routes/api/auth/reset-password/+server';
import { POST as checkoutPost } from '../../../routes/api/checkout/+server';
import { POST as checkoutConfirmPost } from '../../../routes/api/checkout/confirm/+server';
import { GET as v1CustomersGet, PATCH as v1CustomersPatch } from '../../../routes/api/v1/customers/+server';
import { GET as v1OrdersGet, PATCH as v1OrdersPatch } from '../../../routes/api/v1/orders/+server';
import { POST as drupalMigratePost } from '../../../routes/api/v1/migration/drupal/+server';
import { POST as ocfMigratePost } from '../../../routes/api/v1/migration/ocf/+server';
import { getConfiguredApiKey } from '$lib/server/auth/apiAuth';
import {
	customerAddresses,
	customers,
	listings,
	orderItems,
	orders,
	storefrontConfig
} from '$lib/server/db/schema';
import { renderMarkdown, sanitizeUrl } from '$lib/utils/markdown';
import { getStorefrontHealthMetrics } from '$lib/server/metrics';
import { ImageStore } from '$lib/server/storage/ImageStore';
import { eq } from 'drizzle-orm';
import { handle as serverHandle } from '../../../hooks.server';

describe('Customer Auth, Security Hardening & Checkout Lifecycle', () => {
	beforeEach(() => {
		const db = resetDbForTesting();
		const now = new Date().toISOString();
		db.insert(listings)
			.values([
				{
					id: 'lst_test_1',
					inventoryItemId: 'inv_test_1',
					slug: 'belgium-10-francs-1974',
					sku: 'BEL-10F',
					status: 'ACTIVE',
					targetChannel: 'showcase',
					askingPrice: 12.5,
					currency: 'GBP',
					pricingJson: JSON.stringify({ askingPrice: 12.5, currency: 'GBP' }),
					itemJson: JSON.stringify({ title: 'Belgium 10 Francs 1974' }),
					createdAt: now,
					updatedAt: now
				},
				{
					id: 'lst_test_2',
					inventoryItemId: 'inv_test_2',
					slug: 'belgium-20-francs-1980',
					sku: 'BEL-20F',
					status: 'ACTIVE',
					targetChannel: 'showcase',
					askingPrice: 15.0,
					currency: 'GBP',
					pricingJson: JSON.stringify({ askingPrice: 15.0, currency: 'GBP' }),
					itemJson: JSON.stringify({ title: 'Belgium 20 Francs 1980' }),
					createdAt: now,
					updatedAt: now
				}
			])
			.run();
	});

	it('hashes passwords with scrypt and locks out 6-digit verification codes after 5 wrong attempts', async () => {
		const hash = hashPassword('CorrectHorseBatteryStaple!');
		expect(verifyPassword('CorrectHorseBatteryStaple!', hash)).toBe(true);
		expect(verifyPassword('WrongPassword!', hash)).toBe(false);

		const regReq = new Request('http://localhost/api/auth/register', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				name: 'Alice Collector',
				email: 'alice@example.com',
				password: 'CorrectHorseBatteryStaple!'
			})
		});

		const cookiesJar = new Map<string, string>();
		const mockCookies = {
			set: (k: string, v: string) => cookiesJar.set(k, v),
			get: (k: string) => cookiesJar.get(k),
			delete: (k: string) => cookiesJar.delete(k)
		} as any;

		const regRes = await registerPost({
			request: regReq,
			cookies: mockCookies,
			getClientAddress: () => '127.0.0.1'
		} as any);
		expect(regRes.status).toBe(201);
		const regData = await regRes.json();
		expect(regData.customer).toBeUndefined();
		expect(cookiesJar.has('omnix_session')).toBe(false);
		const customerId = getDb()
			.select()
			.from(customers)
			.where(eq(customers.email, 'alice@example.com'))
			.get()!.id;
		const realCode = regData.devVerificationCode;
		expect(realCode).toMatch(/^\d{6}$/);

		// Attempt 5 wrong guesses -> code must lock out on the 5th guess
		const wrongCode = realCode === '000000' ? '999999' : '000000';
		let fifthAttemptReason = '';
		for (let i = 1; i <= 5; i++) {
			const check = verifyEmailCode('alice@example.com', wrongCode, 'VERIFY_EMAIL');
			expect(check.valid).toBe(false);
			if (i === 5) fifthAttemptReason = check.reason || '';
		}
		expect(fifthAttemptReason).toContain('invalidated');

		// Even the real code must now be rejected because the code was invalidated after 5 attempts
		const afterLockout = verifyEmailCode('alice@example.com', realCode, 'VERIFY_EMAIL');
		expect(afterLockout.valid).toBe(false);
		expect(afterLockout.reason).toContain('No active verification code');

		// Issue a fresh code and verify it succeeds
		const freshCode = issueEmailVerificationCode(customerId, 'alice@example.com', 'VERIFY_EMAIL');
		const okVerify = verifyEmailCode('alice@example.com', freshCode, 'VERIFY_EMAIL');
		expect(okVerify.valid).toBe(true);

		// Resend-code returns identical generic message for unknown and already-verified accounts without issuing a code
		const resendUnknown = await resendCodePost({
			request: new Request('http://localhost/api/auth/resend-code', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ email: 'nobody@example.com' })
			}),
			locals: {},
			getClientAddress: () => '127.0.0.1'
		} as any);
		const resendVerified = await resendCodePost({
			request: new Request('http://localhost/api/auth/resend-code', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ email: 'alice@example.com' })
			}),
			locals: {},
			getClientAddress: () => '127.0.0.1'
		} as any);
		const unknownBody = await resendUnknown.json();
		const verifiedBody = await resendVerified.json();
		expect(unknownBody.message).toBe(verifiedBody.message);
		expect(verifiedBody.devVerificationCode).toBeUndefined();

		// Blocked customer cannot receive a session from verify-email
		const db = getDb();
		db.update(customers).set({ status: 'BLOCKED' }).where(eq(customers.id, customerId)).run();
		const blockedCode = issueEmailVerificationCode(customerId, 'alice@example.com', 'VERIFY_EMAIL');
		const blockedVerifyRes = await verifyPost({
			request: new Request('http://localhost/api/auth/verify-email', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ email: 'alice@example.com', code: blockedCode })
			}),
			locals: {},
			cookies: mockCookies,
			getClientAddress: () => '127.0.0.1'
		} as any);
		expect(blockedVerifyRes.status).toBe(403);
	});

	it('enforces Invoice payment approval, ignores client price tampering, and syncs orders/customers with Backoffice API', async () => {
		const cookiesJar = new Map<string, string>();
		const mockCookies = {
			set: (k: string, v: string) => cookiesJar.set(k, v),
			get: (k: string) => cookiesJar.get(k),
			delete: (k: string) => cookiesJar.delete(k)
		} as any;

		// 1. Register & verify customer with default UK address
		const regRes = await registerPost({
			request: new Request('http://localhost/api/auth/register', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					name: 'Bob Numismatist',
					email: 'bob@example.com',
					password: 'SecurePassword123',
					address: {
						line1: '10 Downing Street',
						city: 'London',
						postcode: 'SW1A 2AA',
						countryCode: 'GB',
						countryName: 'United Kingdom'
					}
				})
			}),
			cookies: mockCookies,
			getClientAddress: () => '127.0.0.1'
		} as any);
		const regBody = await regRes.json();

		const verifyRes = await verifyPost({
			request: new Request('http://localhost/api/auth/verify-email', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					email: 'bob@example.com',
					code: regBody.devVerificationCode
				})
			}),
			locals: {},
			cookies: mockCookies,
			getClientAddress: () => '127.0.0.1'
		} as any);
		const verifyBody = await verifyRes.json();

		const session = createCustomerSession(verifyBody.customer.id);
		const verifiedCustomer = getCustomerFromSessionToken(session.token)!;
		expect(verifiedCustomer.emailVerified).toBe(true);
		expect(verifiedCustomer.invoiceApproved).toBe(false);

		// 2. Unapproved customer attempting INVOICE checkout must be rejected (403)
		const unapprovedInvoiceRes = await checkoutPost({
			request: new Request('http://localhost/api/checkout', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					inventoryItemIds: ['inv_test_1', 'inv_test_2'],
					newAddress: {
						recipientName: 'Bob Numismatist',
						line1: '10 Downing Street',
						city: 'London',
						postcode: 'SW1A 2AA',
						countryCode: 'GB',
						countryName: 'United Kingdom'
					},
					shippingOptionId: 'uk_1st',
					paymentMethod: 'INVOICE',
					termsAccepted: true
				})
			}),
			locals: { customer: verifiedCustomer }
		} as any);
		expect(unapprovedInvoiceRes.status).toBe(403);

		// 3. Backoffice approves Invoice payment for Bob via PATCH /api/v1/customers
		const patchCustRes = await v1CustomersPatch({
			request: new Request('http://localhost/api/v1/customers', {
				method: 'PATCH',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${getConfiguredApiKey()}`
				},
				body: JSON.stringify({
					customerId: verifiedCustomer.id,
					invoiceApproved: true
				})
			}),
			platform: {}
		} as any);
		expect(patchCustRes.status).toBe(200);

		const refreshedCustomer = getCustomerFromSessionToken(session.token)!;
		expect(refreshedCustomer.invoiceApproved).toBe(true);

		// 3b. Admin denies / revokes Pay by Invoice privilege
		const denyCustRes = await v1CustomersPatch({
			request: new Request('http://localhost/api/v1/customers', {
				method: 'PATCH',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${getConfiguredApiKey()}`
				},
				body: JSON.stringify({
					customerId: verifiedCustomer.id,
					invoiceApproved: false,
					invoiceRequested: false
				})
			}),
			platform: {}
		} as any);
		expect(denyCustRes.status).toBe(200);

		const deniedCustomer = getCustomerFromSessionToken(session.token)!;
		expect(deniedCustomer.invoiceApproved).toBe(false);
		expect(deniedCustomer.invoiceRequested).toBe(false);

		// Re-approve for remaining checkout tests
		await v1CustomersPatch({
			request: new Request('http://localhost/api/v1/customers', {
				method: 'PATCH',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${getConfiguredApiKey()}`
				},
				body: JSON.stringify({
					customerId: verifiedCustomer.id,
					invoiceApproved: true
				})
			}),
			platform: {}
		} as any);

		// 4. Online PAYPAL checkout calculates exact server-side subtotal (12.50 + 15.00 = 27.50) + UK 1st (1.25) = 28.75
		const onlineCheckoutRes = await checkoutPost({
			request: new Request('http://localhost/api/checkout', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					inventoryItemIds: ['inv_test_1', 'inv_test_2'],
					newAddress: {
						recipientName: 'Bob Numismatist',
						line1: '10 Downing Street',
						city: 'London',
						postcode: 'SW1A 2AA',
						countryCode: 'GB',
						countryName: 'United Kingdom'
					},
					shippingOptionId: 'uk_1st',
					paymentMethod: 'PAYPAL',
					termsAccepted: true
				})
			}),
			locals: { customer: refreshedCustomer }
		} as any);
		expect(onlineCheckoutRes.status).toBe(201);
		const onlineOrderData = await onlineCheckoutRes.json();
		expect(onlineOrderData.order.subtotalAmount).toBe(27.5);
		expect(onlineOrderData.order.shippingAmount).toBe(1.25);
		expect(onlineOrderData.order.totalAmount).toBe(28.75);
		expect(onlineOrderData.order.status).toBe('CHECKOUT_LOCK');

		// 5. Confirm online payment -> transitions to PAID and marks listings SOLD
		const confirmRes = await checkoutConfirmPost({
			request: new Request('http://localhost/api/checkout/confirm', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					orderId: onlineOrderData.order.id,
					simulatedDevPayment: true
				})
			}),
			locals: { customer: refreshedCustomer }
		} as any);
		expect(confirmRes.status).toBe(200);
		const confirmedData = await confirmRes.json();
		expect(confirmedData.order.status).toBe('PAID');

		// 6. Backoffice fetches orders via GET /api/v1/orders and marks order DISPATCHED
		const ordersGetRes = await v1OrdersGet({
			request: new Request('http://localhost/api/v1/orders', {
				headers: { Authorization: `Bearer ${getConfiguredApiKey()}` }
			}),
			platform: {}
		} as any);
		const ordersList = await ordersGetRes.json();
		expect(ordersList.orders.length).toBe(1);
		expect(ordersList.orders[0].items.length).toBe(2);

		const dispatchRes = await v1OrdersPatch({
			request: new Request('http://localhost/api/v1/orders', {
				method: 'PATCH',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${getConfiguredApiKey()}`
				},
				body: JSON.stringify({
					orderId: onlineOrderData.order.id,
					status: 'DISPATCHED',
					trackingNumber: 'RM123456789GB'
				})
			}),
			platform: {}
		} as any);
		expect(dispatchRes.status).toBe(200);
		const dispatchedData = await dispatchRes.json();
		expect(dispatchedData.order.status).toBe('DISPATCHED');
		expect(dispatchedData.order.trackingNumber).toBe('RM123456789GB');

		// 7. Backoffice fetches customers via GET /api/v1/customers and sees paidOrderCount = 1, totalSpent = 28.75
		const custListRes = await v1CustomersGet({
			request: new Request('http://localhost/api/v1/customers', {
				headers: { Authorization: `Bearer ${getConfiguredApiKey()}` }
			}),
			platform: {}
		} as any);
		const custList = await custListRes.json();
		expect(custList.customers.length).toBe(1);
		expect(custList.customers[0].paidOrderCount).toBe(1);
		expect(custList.customers[0].totalSpent).toBe(28.75);
	});

	it('imports Drupal archive customers and orders and allows returning customer to claim account', async () => {
		const migrateRes = await drupalMigratePost({
			request: new Request('http://localhost/api/v1/migration/drupal', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${getConfiguredApiKey()}`
				},
				body: JSON.stringify({
					source: 'Omnix BackOffice Migration',
					version: '1.0',
					customers: [
						{
							id: 'cust_7e45076d',
							name: 'Roger Bounds',
							email: 'boundsfamily@btinternet.com',
							orderCount: 21,
							totalSpend: 448.5
						}
					],
					orders: [
						{
							orderId: 16,
							orderReference: 'ORD-16',
							status: 'COMPLETED',
							customerName: 'Roger Bounds',
							customerEmail: 'boundsfamily@btinternet.com',
							orderDate: '2011-04-06',
							currency: 'GBP',
							totalAmount: 10,
							itemCount: 2,
							items: [
								{
									referenceItemId: '042ea367-ea5c-4d44-a78c-3e474cc229f7',
									sku: '25',
									drupalNid: 25,
									title: 'Great Britain Half Crown 1944',
									conditionGrade: 'GVF',
									soldPrice: 5,
									currency: 'GBP'
								},
								{
									referenceItemId: '49723901-f198-4782-8bd1-3195f38d7d42',
									sku: '36',
									drupalNid: 36,
									title: 'Great Britain Half Crown 1945',
									conditionGrade: 'GVF',
									soldPrice: 5,
									currency: 'GBP'
								}
							]
						}
					]
				})
			}),
			platform: {}
		} as any);

		expect(migrateRes.status).toBe(200);
		const migrateData = await migrateRes.json();
		expect(migrateData.importedCustomers).toBe(1);
		expect(migrateData.importedOrders).toBe(1);
		expect(migrateData.importedItems).toBe(2);

		// Attempting to login before claiming returns generic 401 without enumerating legacy status
		const loginAttempt = await loginPost({
			request: new Request('http://localhost/api/auth/login', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					email: 'boundsfamily@btinternet.com',
					password: 'AnyPassword123!'
				})
			}),
			cookies: { set: () => {} },
			getClientAddress: () => '10.0.0.55'
		} as any);
		expect(loginAttempt.status).toBe(401);
		const loginAttemptData = await loginAttempt.json();
		expect(loginAttemptData.error).toBe('Unauthorized');

		// Registering with a migrated email must NOT write CLAIM_PENDING, leak customer PII, or inject addresses
		const claimCookies = new Map<string, string>();
		const claimRes = await registerPost({
			request: new Request('http://localhost/api/auth/register', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					name: 'Tampered Name',
					phone: '+44 0000 000000',
					email: 'boundsfamily@btinternet.com',
					password: 'AttackerChosenPassword123!',
					address: {
						line1: '99 Attacker Lane',
						city: 'Nowhere',
						postcode: 'ZZ1 1ZZ',
						countryCode: 'GB',
						countryName: 'United Kingdom'
					}
				})
			}),
			cookies: { set: (k: string, v: string) => claimCookies.set(k, v) },
			getClientAddress: () => '10.0.0.55'
		} as any);
		expect(claimRes.status).toBe(201);
		const claimData = await claimRes.json();
		expect(claimData.success).toBe(true);
		expect(claimData.customer).toBeUndefined();
		expect(claimData.devVerificationCode).toBeUndefined();
		expect(claimCookies.size).toBe(0);

		const legacyRowAfterRegister = getDb()
			.select()
			.from(customers)
			.where(eq(customers.id, 'cust_7e45076d'))
			.get()!;
		expect(legacyRowAfterRegister.passwordHash).toBe('LEGACY_UNCLAIMED');
		expect(legacyRowAfterRegister.name).toBe('Roger Bounds');
		expect(legacyRowAfterRegister.phone).toBeNull();
		expect(legacyRowAfterRegister.invoiceApproved).toBe(true);
		expect(
			getDb().select().from(customerAddresses).where(eq(customerAddresses.customerId, 'cust_7e45076d')).all()
		).toHaveLength(0);

		// Legitimate owner claims legacy account securely via forgot-password -> reset-password
		const forgotRes = await forgotPasswordPost({
			request: new Request('http://localhost/api/auth/forgot-password', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ email: 'boundsfamily@btinternet.com' })
			}),
			getClientAddress: () => '10.0.0.55'
		} as any);
		expect(forgotRes.status).toBe(200);
		const forgotData = await forgotRes.json();
		expect(forgotData.devVerificationCode).toMatch(/^\d{6}$/);

		const resetRes = await resetPasswordPost({
			request: new Request('http://localhost/api/auth/reset-password', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					email: 'boundsfamily@btinternet.com',
					code: forgotData.devVerificationCode,
					newPassword: 'OwnerSecurePassword123!'
				})
			}),
			cookies: { set: () => {} },
			getClientAddress: () => '10.0.0.55'
		} as any);
		expect(resetRes.status).toBe(200);

		// Now login succeeds with the owner's password, and fails with attacker's password
		const loginAttacker = await loginPost({
			request: new Request('http://localhost/api/auth/login', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					email: 'boundsfamily@btinternet.com',
					password: 'AttackerChosenPassword123!'
				})
			}),
			cookies: { set: () => {} },
			getClientAddress: () => '10.0.0.55'
		} as any);
		expect(loginAttacker.status).toBe(401);

		const loginAfterClaim = await loginPost({
			request: new Request('http://localhost/api/auth/login', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					email: 'boundsfamily@btinternet.com',
					password: 'OwnerSecurePassword123!'
				})
			}),
			cookies: { set: () => {} },
			getClientAddress: () => '10.0.0.55'
		} as any);
		expect(loginAfterClaim.status).toBe(200);

		// Re-registering an already-active email returns generic 201 (no 409 enumeration)
		const dupRegRes = await registerPost({
			request: new Request('http://localhost/api/auth/register', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					name: 'Duplicate Probe',
					email: 'boundsfamily@btinternet.com',
					password: 'ProbePassword123!'
				})
			}),
			cookies: { set: () => {} },
			getClientAddress: () => '10.0.0.56'
		} as any);
		expect(dupRegRes.status).toBe(201);
		const dupRegData = await dupRegRes.json();
		expect(dupRegData.success).toBe(true);
		expect(dupRegData.customer).toBeUndefined();
	});

	it('automatically expires stale AWAITING_PAYMENT orders and restores listing to ACTIVE', () => {
		const db = getDb();
		const pastIso = new Date(Date.now() - 3600 * 1000).toISOString();

		// Set listing to RESERVED
		db.update(listings)
			.set({ status: 'RESERVED' })
			.where(eq(listings.id, 'lst_test_1'))
			.run();

		// Insert expired AWAITING_PAYMENT order
		db.insert(orders)
			.values({
				id: 'ord_stale_hold',
				orderNumber: 'ORD-2026-9999',
				customerId: 'cust_anon_hold',
				customerEmail: 'buyer@example.com',
				customerName: 'Buyer',
				status: 'AWAITING_PAYMENT',
				paymentMethod: 'CHEQUE',
				subtotalAmount: 12.5,
				shippingOptionId: 'uk_1st',
				shippingLabel: 'Royal Mail 1st Class',
				shippingAmount: 1.25,
				totalAmount: 13.75,
				currency: 'GBP',
				shippingAddressJson: JSON.stringify({ line1: '1 High St' }),
				expiresAt: pastIso,
				createdAt: pastIso,
				updatedAt: pastIso
			})
			.run();

		db.insert(orderItems)
			.values({
				id: 'ori_stale_1',
				orderId: 'ord_stale_hold',
				inventoryItemId: 'inv_test_1',
				listingId: 'lst_test_1',
				title: 'Belgium 10 Francs 1974',
				price: 12.5,
				currency: 'GBP'
			})
			.run();

		const expiredCount = expireStaleCheckoutLocks();
		expect(expiredCount).toBe(1);

		const updatedOrder = db.select().from(orders).where(eq(orders.id, 'ord_stale_hold')).get();
		expect(updatedOrder?.status).toBe('CANCELLED');

		const updatedListing = db.select().from(listings).where(eq(listings.id, 'lst_test_1')).get();
		expect(updatedListing?.status).toBe('ACTIVE');
	});

	it('sanitizes markdown URLs and rejects javascript: and data: links', () => {
		const unsafeMarkdown = '[Click Me](javascript:alert("XSS")) and [Malicious](data:text/html;base64,PHNjcmlwdD4=) and [Valid](https://example.com)';
		const html = renderMarkdown(unsafeMarkdown);

		expect(html).not.toContain('href="javascript:');
		expect(html).not.toContain('href="data:');
		expect(html).toContain('href="https://example.com"');

		expect(sanitizeUrl('javascript:alert(1)')).toBe('#');
		expect(sanitizeUrl('data:text/html;base64,abc')).toBe('#');
		expect(sanitizeUrl('//evil.com')).toBe('#');
		expect(sanitizeUrl('/safe/path')).toBe('/safe/path');
		expect(sanitizeUrl('https://example.com/item')).toBe('https://example.com/item');
	});

	it('ImageStore enforces strict image MIME types, magic bytes, and rejects SVG / HTML or invalid hashes', () => {
		const svgBytes = new TextEncoder().encode('<svg onload="alert(1)"></svg>');
		expect(() => ImageStore.storeImage(svgBytes, 'image/svg+xml')).toThrow(/Unsupported or unsafe image MIME type/);
		expect(() => ImageStore.storeImage(svgBytes, 'text/html')).toThrow(/Unsupported or unsafe image MIME type/);
		// Spoofed MIME header with non-image bytes must be rejected by magic-byte check
		expect(() => ImageStore.storeImage(svgBytes, 'image/jpeg')).toThrow(/magic bytes/);
		expect(() => ImageStore.storeImage(new Uint8Array([]), 'image/png')).toThrow(/magic bytes/);

		const validJpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
		const stored = ImageStore.storeImage(validJpegBytes, 'IMAGE/JPEG; charset=utf-8');
		expect(stored.sha256Hash).toMatch(/^[0-9a-f]{64}$/i);
		expect(stored.mimeType).toBe('image/jpeg');
		expect(ImageStore.getImage(stored.sha256Hash)?.mimeType).toBe('image/jpeg');

		const validPngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
		expect(ImageStore.storeImage(validPngBytes, 'image/png').mimeType).toBe('image/png');

		const validGifBytes = new TextEncoder().encode('GIF89a\x01\x00');
		expect(ImageStore.storeImage(validGifBytes, 'image/gif').mimeType).toBe('image/gif');

		const validWebpBytes = new TextEncoder().encode('RIFF\x00\x00\x00\x00WEBP');
		expect(ImageStore.storeImage(validWebpBytes, 'image/webp').mimeType).toBe('image/webp');

		expect(ImageStore.getImage('../etc/passwd')).toBeNull();
		expect(ImageStore.getImage('not-a-hash')).toBeNull();
	});

	it('handles complete forgot password and password reset flow with verification code and session issuance', async () => {
		// 1. Register and verify a customer
		const cookiesJar = new Map<string, string>();
		const mockCookies = {
			set: (k: string, v: string) => cookiesJar.set(k, v),
			get: (k: string) => cookiesJar.get(k),
			delete: (k: string) => cookiesJar.delete(k)
		} as any;

		const regRes = await registerPost({
			request: new Request('http://localhost/api/auth/register', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					name: 'Bob Numismatist',
					email: 'bob@example.com',
					password: 'OriginalPassword123!'
				})
			}),
			cookies: mockCookies,
			getClientAddress: () => '127.0.0.1'
		} as any);
		expect(regRes.status).toBe(201);
		const regData = await regRes.json();

		// Verify email so account is active
		verifyEmailCode('bob@example.com', regData.devVerificationCode, 'VERIFY_EMAIL');

		// 2. Request forgot-password with unknown email -> returns 200 without leaking existence
		const unknownRes = await forgotPasswordPost({
			request: new Request('http://localhost/api/auth/forgot-password', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ email: 'nonexistent@example.com' })
			}),
			getClientAddress: () => '127.0.0.1'
		} as any);
		expect(unknownRes.status).toBe(200);
		const unknownData = await unknownRes.json();
		expect(unknownData.success).toBe(true);
		expect(unknownData.devVerificationCode).toBeUndefined();

		// 3. Request forgot-password with registered email -> issues 6-digit RESET_PASSWORD code
		const forgotRes = await forgotPasswordPost({
			request: new Request('http://localhost/api/auth/forgot-password', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ email: 'bob@example.com' })
			}),
			getClientAddress: () => '127.0.0.1'
		} as any);
		expect(forgotRes.status).toBe(200);
		const forgotData = await forgotRes.json();
		expect(forgotData.success).toBe(true);
		const resetCode = forgotData.devVerificationCode;
		expect(resetCode).toMatch(/^\d{6}$/);

		// 4. Attempt reset with short password (< 8 chars) -> 400
		const shortPassRes = await resetPasswordPost({
			request: new Request('http://localhost/api/auth/reset-password', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					email: 'bob@example.com',
					code: resetCode,
					newPassword: 'short'
				})
			}),
			cookies: mockCookies,
			getClientAddress: () => '127.0.0.1'
		} as any);
		expect(shortPassRes.status).toBe(400);

		// 5. Attempt reset with wrong code -> 400
		const wrongCodeRes = await resetPasswordPost({
			request: new Request('http://localhost/api/auth/reset-password', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					email: 'bob@example.com',
					code: '000000' === resetCode ? '111111' : '000000',
					newPassword: 'BrandNewPassword123!'
				})
			}),
			cookies: mockCookies,
			getClientAddress: () => '127.0.0.1'
		} as any);
		expect(wrongCodeRes.status).toBe(400);

		// 6. Valid reset -> updates password, issues new session cookie
		const validResetRes = await resetPasswordPost({
			request: new Request('http://localhost/api/auth/reset-password', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					email: 'bob@example.com',
					code: resetCode,
					newPassword: 'BrandNewPassword123!'
				})
			}),
			cookies: mockCookies,
			getClientAddress: () => '127.0.0.1'
		} as any);
		expect(validResetRes.status).toBe(200);
		const validResetData = await validResetRes.json();
		expect(validResetData.success).toBe(true);
		expect(mockCookies.get('omnix_session')).toBeDefined();

		// 7. Old password no longer works
		const oldLogin = await loginPost({
			request: new Request('http://localhost/api/auth/login', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					email: 'bob@example.com',
					password: 'OriginalPassword123!'
				})
			}),
			cookies: mockCookies,
			getClientAddress: () => '127.0.0.1'
		} as any);
		expect(oldLogin.status).toBe(401);

		// 8. New password logs in successfully
		const newLogin = await loginPost({
			request: new Request('http://localhost/api/auth/login', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					email: 'bob@example.com',
					password: 'BrandNewPassword123!'
				})
			}),
			cookies: mockCookies,
			getClientAddress: () => '127.0.0.1'
		} as any);
		expect(newLogin.status).toBe(200);
		const newLoginData = await newLogin.json();
		expect(newLoginData.customer.email).toBe('bob@example.com');
	});

	it('allows payment gateway webhooks to confirm orders via Bearer token without a customer session', async () => {
		const db = getDb();
		const nowIso = new Date().toISOString();

		// Create an order in CHECKOUT_LOCK state
		db.insert(orders)
			.values({
				id: 'ord_webhook_test',
				orderNumber: 'ORD-2026-8888',
				customerId: 'cust_webhook_cust',
				customerEmail: 'webhook_test@example.com',
				customerName: 'Webhook Buyer',
				status: 'CHECKOUT_LOCK',
				paymentMethod: 'STRIPE',
				subtotalAmount: 15.0,
				shippingOptionId: 'uk_1st',
				shippingLabel: 'Royal Mail 1st Class',
				shippingAmount: 1.25,
				totalAmount: 16.25,
				currency: 'GBP',
				shippingAddressJson: JSON.stringify({ line1: '12 Downing St' }),
				expiresAt: new Date(Date.now() + 1000 * 600).toISOString(),
				createdAt: nowIso,
				updatedAt: nowIso
			})
			.run();

		db.insert(orderItems)
			.values({
				id: 'ori_webhook_1',
				orderId: 'ord_webhook_test',
				inventoryItemId: 'inv_test_2',
				listingId: 'lst_test_2',
				title: 'Belgium 20 Francs 1980',
				price: 15.0,
				currency: 'GBP'
			})
			.run();

		// Webhook calls confirm with Bearer token and NO customer session
		const webhookRes = await checkoutConfirmPost({
			request: new Request('http://localhost/api/checkout/confirm', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${getConfiguredApiKey()}`
				},
				body: JSON.stringify({
					orderId: 'ord_webhook_test',
					paymentReference: 'pi_stripe_webhook_9999'
				})
			}),
			locals: {}
		} as any);

		expect(webhookRes.status).toBe(200);
		const webhookData = await webhookRes.json();
		expect(webhookData.success).toBe(true);
		expect(webhookData.order.status).toBe('PAID');
		expect(webhookData.order.paymentReference).toBe('pi_stripe_webhook_9999');

		const listingRow = db.select().from(listings).where(eq(listings.id, 'lst_test_2')).get();
		expect(listingRow?.status).toBe('SOLD');
	});

	it('serverHandle injects strict security headers including Content-Security-Policy', async () => {
		const mockEvent: any = {
			cookies: { get: () => undefined },
			locals: {}
		};
		const response = await serverHandle({
			event: mockEvent,
			resolve: async () => new Response('<!DOCTYPE html><html><body>Test</body></html>', { status: 200 })
		});

		expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
		expect(response.headers.get('X-Frame-Options')).toBe('SAMEORIGIN');
		expect(response.headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
		expect(response.headers.get('Permissions-Policy')).toBe('geolocation=(), microphone=(), camera=()');
		expect(response.headers.get('Content-Security-Policy')).toContain("default-src 'self'");
		expect(response.headers.get('Content-Security-Policy')).toContain("object-src 'none'");
	});

	it('imports omnix_common_v1 OCF customers, addresses, rich orders, SKU image hashes, and CMS pages', async () => {
		const res = await ocfMigratePost({
			request: new Request('http://localhost/api/v1/migration/ocf', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${getConfiguredApiKey()}`
				},
				body: JSON.stringify({
					format: 'omnix_common_v1',
					source: 'Omnix Shop Export',
					items: [
						{
							sku: 'BEL-10F',
							title: 'Belgium 10 Francs 1974',
							primary_image_hash: 'hash_bel_10f'
						}
					],
					customers: [
						{
							id: 'cust_ocf_alice',
							name: 'Alice Collector',
							email: 'alice.ocf@example.co.uk',
							phone: '+44 7700 900123',
							invoiceApproved: false,
							notes: 'Prefers tracked Royal Mail',
							addresses: [
								{
									id: 'addr_alice_1',
									label: 'Work',
									recipientName: 'Alice Collector',
									line1: '10 Numismatic Way',
									city: 'York',
									postcode: 'YO1 7AA',
									countryCode: 'GB',
									countryName: 'United Kingdom',
									isDefault: true
								}
							]
						}
					],
					orders: [
						{
							orderNumber: 'ORD-OCF-2001',
							status: 'DISPATCHED',
							paymentMethod: 'STRIPE',
							customerName: 'Alice Collector',
							customerEmail: 'alice.ocf@example.co.uk',
							shippingLabel: 'Special Delivery',
							shippingAmount: 7.5,
							taxAmount: 1.25,
							trackingNumber: 'RM999888777GB',
							shippingAddress: { line1: '10 Numismatic Way', postcode: 'YO1 7AA' },
							currency: 'GBP',
							items: [
								{
									sku: 'BEL-10F',
									title: 'Belgium 10 Francs 1974',
									price: 12.5,
									currency: 'GBP'
								}
							]
						}
					],
					pages: {
						about: {
							headline: 'About Our Coin Shop',
							bodyMarkdown: 'Independent numismatist since 1998.'
						}
					}
				})
			}),
			platform: {}
		} as any);

		expect(res.status).toBe(200);
		const body = await res.json();
		expect(body.format).toBe('omnix_common_v1');
		expect(body.importedCustomers).toBe(1);
		expect(body.importedOrders).toBe(1);
		expect(body.importedItems).toBe(1);
		expect(body.updatedPages).toBe(true);

		const db = getDb();
		const custRow = db.select().from(customers).where(eq(customers.email, 'alice.ocf@example.co.uk')).get();
		expect(custRow?.passwordHash).toBe('LEGACY_UNCLAIMED');
		expect(custRow?.phone).toBe('+44 7700 900123');
		expect(custRow?.invoiceApproved).toBe(false);
		expect(custRow?.notes).toBe('Prefers tracked Royal Mail');

		const addrRows = db
			.select()
			.from(customerAddresses)
			.where(eq(customerAddresses.customerId, 'cust_ocf_alice'))
			.all();
		expect(addrRows).toHaveLength(1);
		expect(addrRows[0].postcode).toBe('YO1 7AA');
		expect(addrRows[0].label).toBe('Work');

		const ordRow = db.select().from(orders).where(eq(orders.orderNumber, 'ORD-OCF-2001')).get();
		expect(ordRow?.shippingLabel).toBe('Special Delivery');
		expect(ordRow?.shippingAmount).toBe(7.5);
		expect(ordRow?.taxAmount).toBe(1.25);
		expect(ordRow?.trackingNumber).toBe('RM999888777GB');
		expect(ordRow?.totalAmount).toBe(21.25);

		const ordItemRows = db.select().from(orderItems).where(eq(orderItems.orderId, ordRow!.id)).all();
		expect(ordItemRows).toHaveLength(1);
		expect(ordItemRows[0].inventoryItemId).toBe('inv_test_1');
		expect(ordItemRows[0].listingId).toBe('lst_test_1');
		expect(ordItemRows[0].primaryImageHash).toBe('hash_bel_10f');

		const cfg = db.select().from(storefrontConfig).where(eq(storefrontConfig.id, 1)).get();
		expect(cfg?.aboutHeadline).toBe('About Our Coin Shop');
		expect(cfg?.aboutMarkdown).toBe('Independent numismatist since 1998.');
	});

	it('synthesizes customer and order from SOLD items in omnix_common_v1 when customers/orders are omitted', async () => {
		const res = await ocfMigratePost({
			request: new Request('http://localhost/api/v1/migration/ocf', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${getConfiguredApiKey()}`
				},
				body: JSON.stringify({
					format: 'omnix_common_v1',
					source: 'Legacy Catalog + Inventory',
					items: [
						{
							sku: 'COIN-900',
							country: 'Great Britain',
							denomination: 'Half Crown',
							year: 1945,
							inventory: {
								status: 'SOLD',
								sold_price: 9.5,
								sold_date: '2024-02-14',
								sold_to: 'Bob Collector',
								currency: 'GBP',
								custom_attributes: {
									order_id: '777',
									email: 'bob.sold@example.com'
								}
							}
						}
					]
				})
			}),
			platform: {}
		} as any);

		expect(res.status).toBe(200);
		const data = await res.json();
		expect(data.importedCustomers).toBe(1);
		expect(data.importedOrders).toBe(1);
		expect(data.importedItems).toBe(1);

		const db = getDb();
		const ord = db.select().from(orders).where(eq(orders.orderNumber, 'ORD-777')).get();
		expect(ord?.customerEmail).toBe('bob.sold@example.com');
		expect(ord?.totalAmount).toBe(9.5);
	});

	it('rejects unsupported OCF format identifiers with 400', async () => {
		const res = await ocfMigratePost({
			request: new Request('http://localhost/api/v1/migration/ocf', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${getConfiguredApiKey()}`
				},
				body: JSON.stringify({
					format: 'unknown_format_v99',
					customers: []
				})
			}),
			platform: {}
		} as any);

		expect(res.status).toBe(400);
	});

	it('imports blank-email offline orders, counts them in storefrontCounts, and upgrades existing orders in-place on re-import', async () => {
		const historicalCustUpdatedAt = '2024-06-15T12:00:00.000Z';
		const firstRes = await ocfMigratePost({
			request: new Request('http://localhost/api/v1/migration/ocf', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${getConfiguredApiKey()}`
				},
				body: JSON.stringify({
					format: 'omnix_common_v1',
					customers: [
						{
							id: 'cust_ocf_c1',
							name: 'Claire Collector',
							email: 'claire.offline.test@example.co.uk',
							createdAt: '2024-06-01T10:00:00.000Z',
							updatedAt: historicalCustUpdatedAt
						}
					],
					orders: [
						{
							id: 'ord_mail_1',
							orderNumber: 'ORD-MAIL-1',
							customerId: 'cust_ocf_c1',
							customerEmail: 'claire.offline.test@example.co.uk',
							customerName: 'Claire Collector',
							status: 'PAID',
							paymentMethod: 'PAYPAL',
							subtotalAmount: 10.0,
							shippingLabel: 'Standard',
							shippingAmount: 1.5,
							totalAmount: 11.5,
							createdAt: '2024-06-10T10:00:00.000Z',
							items: [
								{
									id: 'oi_mail_1',
									sku: 'COIN-101',
									title: 'Old Item Title',
									price: 10.0
								}
							]
						},
						{
							id: 'ord_offline_1',
							orderNumber: 'ORD-OFFLINE-1',
							customerId: 'cust_legacy_unassigned',
							customerEmail: '',
							customerName: 'Offline / Direct Sale',
							status: 'DISPATCHED',
							paymentMethod: 'CASH',
							subtotalAmount: 25.0,
							shippingLabel: 'In Person',
							shippingAmount: 0.0,
							totalAmount: 25.0,
							createdAt: '2024-06-11T10:00:00.000Z',
							items: [
								{
									id: 'oi_offline_1',
									sku: 'COIN-102',
									title: 'Offline Direct Coin',
									price: 25.0
								}
							]
						}
					]
				})
			}),
			platform: {}
		} as any);

		expect(firstRes.status).toBe(200);
		const firstBody = await firstRes.json();
		expect(firstBody.importedCustomers).toBe(1);
		expect(firstBody.importedOrders).toBe(2);
		expect(firstBody.importedItems).toBe(2);

		const db = getDb();
		const metrics1 = getStorefrontHealthMetrics(db, { forceRefreshSlowMetrics: true });
		expect(metrics1.backofficeSync.storefrontCounts.customersCount).toBe(1);
		expect(metrics1.backofficeSync.storefrontCounts.ordersCount).toBe(2);

		const offlineRow = db.select().from(orders).where(eq(orders.orderNumber, 'ORD-OFFLINE-1')).get();
		expect(offlineRow?.customerId).toBe('cust_legacy_unassigned');
		expect(offlineRow?.customerEmail).toBe('');

		// Re-import with upgraded details on ORD-MAIL-1 and omitted updatedAt on customer
		const secondRes = await ocfMigratePost({
			request: new Request('http://localhost/api/v1/migration/ocf', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${getConfiguredApiKey()}`
				},
				body: JSON.stringify({
					format: 'omnix_common_v1',
					customers: [
						{
							id: 'cust_ocf_c1',
							name: 'Claire Collector',
							email: 'claire.offline.test@example.co.uk'
						}
					],
					orders: [
						{
							id: 'ord_mail_1',
							orderNumber: 'ORD-MAIL-1',
							customerId: 'cust_ocf_c1',
							customerEmail: 'claire.offline.test@example.co.uk',
							customerName: 'Claire Collector',
							status: 'DISPATCHED',
							paymentMethod: 'PAYPAL',
							subtotalAmount: 10.0,
							shippingLabel: 'Tracked 24',
							shippingAmount: 3.5,
							totalAmount: 13.5,
							shippingAddress: { line1: '99 High St', city: 'York', postcode: 'SW1A 1AA' },
							createdAt: '2024-06-10T10:00:00.000Z',
							items: [
								{
									id: 'oi_mail_1',
									sku: 'COIN-101',
									title: 'Upgraded Item Title',
									price: 10.0
								}
							]
						},
						{
							id: 'ord_offline_1',
							orderNumber: 'ORD-OFFLINE-1',
							customerId: 'cust_legacy_unassigned',
							customerEmail: '',
							customerName: 'Offline / Direct Sale',
							status: 'DISPATCHED',
							paymentMethod: 'CASH',
							subtotalAmount: 25.0,
							shippingLabel: 'In Person',
							shippingAmount: 0.0,
							totalAmount: 25.0,
							createdAt: '2024-06-11T10:00:00.000Z',
							items: [
								{
									id: 'oi_offline_1',
									sku: 'COIN-102',
									title: 'Offline Direct Coin',
									price: 25.0
								}
							]
						}
					]
				})
			}),
			platform: {}
		} as any);

		expect(secondRes.status).toBe(200);
		const secondBody = await secondRes.json();
		expect(secondBody.importedCustomers).toBe(0);
		expect(secondBody.importedOrders).toBe(0);

		const allOrders = db.select().from(orders).all();
		expect(allOrders).toHaveLength(2);

		const upgradedMail = db.select().from(orders).where(eq(orders.orderNumber, 'ORD-MAIL-1')).get();
		expect(upgradedMail?.status).toBe('DISPATCHED');
		expect(upgradedMail?.shippingLabel).toBe('Tracked 24');
		expect(upgradedMail?.shippingAmount).toBe(3.5);
		expect(upgradedMail?.totalAmount).toBe(13.5);
		expect(JSON.parse(upgradedMail?.shippingAddressJson ?? '{}').postcode).toBe('SW1A 1AA');

		const mailItems = db.select().from(orderItems).where(eq(orderItems.orderId, upgradedMail!.id)).all();
		expect(mailItems).toHaveLength(1);
		expect(mailItems[0].title).toBe('Upgraded Item Title');

		const custRow = db
			.select()
			.from(customers)
			.where(eq(customers.email, 'claire.offline.test@example.co.uk'))
			.get();
		expect(custRow?.updatedAt).toBe(historicalCustUpdatedAt);
	});

	it('rejects oversized passwords (>128 chars) in scrypt helpers and auth endpoints to prevent DoS', async () => {
		const hugePassword = 'A'.repeat(129);
		const validHash = hashPassword('ValidPassword123!');

		expect(() => hashPassword(hugePassword)).toThrow(/128 characters/);
		expect(verifyPassword(hugePassword, validHash)).toBe(false);

		const regRes = await registerPost({
			request: new Request('http://localhost/api/auth/register', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					name: 'DoS Test',
					email: 'dos@example.com',
					password: hugePassword
				})
			}),
			cookies: { set: () => {} },
			getClientAddress: () => '10.0.0.99'
		} as any);
		expect(regRes.status).toBe(400);

		const loginRes = await loginPost({
			request: new Request('http://localhost/api/auth/login', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					email: 'dos@example.com',
					password: hugePassword
				})
			}),
			cookies: { set: () => {} },
			getClientAddress: () => '10.0.0.99'
		} as any);
		expect(loginRes.status).toBe(401);

		const resetRes = await resetPasswordPost({
			request: new Request('http://localhost/api/auth/reset-password', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					email: 'dos@example.com',
					code: '123456',
					newPassword: hugePassword
				})
			}),
			cookies: { set: () => {} },
			getClientAddress: () => '10.0.0.99'
		} as any);
		expect(resetRes.status).toBe(400);
	});

	it('returns identical generic errors from verify-email and reset-password for existing vs non-existing accounts', async () => {
		const db = getDb();
		const now = new Date().toISOString();
		db.insert(customers)
			.values({
				id: 'cus_enum_1',
				email: 'exists@example.com',
				passwordHash: hashPassword('StrongPass123!'),
				name: 'Existing User',
				emailVerified: false,
				status: 'ACTIVE',
				createdAt: now,
				updatedAt: now
			})
			.run();

		// Issue active codes for the existing user
		issueEmailVerificationCode('cus_enum_1', 'exists@example.com', 'VERIFY_EMAIL');
		issueEmailVerificationCode('cus_enum_1', 'exists@example.com', 'RESET_PASSWORD');

		const verifyExisting = await verifyPost({
			request: new Request('http://localhost/api/auth/verify-email', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ email: 'exists@example.com', code: '000000' })
			}),
			locals: {},
			cookies: { set: () => {} },
			getClientAddress: () => '10.0.0.50'
		} as any);
		const verifyUnknown = await verifyPost({
			request: new Request('http://localhost/api/auth/verify-email', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ email: 'missing@example.com', code: '000000' })
			}),
			locals: {},
			cookies: { set: () => {} },
			getClientAddress: () => '10.0.0.50'
		} as any);
		expect(verifyExisting.status).toBe(400);
		expect(verifyUnknown.status).toBe(400);
		expect(await verifyExisting.json()).toEqual(await verifyUnknown.json());

		const resetExisting = await resetPasswordPost({
			request: new Request('http://localhost/api/auth/reset-password', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					email: 'exists@example.com',
					code: '000000',
					newPassword: 'NewStrongPassword123!'
				})
			}),
			cookies: { set: () => {} },
			getClientAddress: () => '10.0.0.50'
		} as any);
		const resetUnknown = await resetPasswordPost({
			request: new Request('http://localhost/api/auth/reset-password', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					email: 'missing@example.com',
					code: '000000',
					newPassword: 'NewStrongPassword123!'
				})
			}),
			cookies: { set: () => {} },
			getClientAddress: () => '10.0.0.50'
		} as any);
		expect(resetExisting.status).toBe(400);
		expect(resetUnknown.status).toBe(400);
		expect(await resetExisting.json()).toEqual(await resetUnknown.json());
	});
});
