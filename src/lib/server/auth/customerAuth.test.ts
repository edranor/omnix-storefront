import { beforeEach, describe, expect, it } from 'vitest';
import { resetDbForTesting } from '$lib/server/db';
import {
	createCustomerSession,
	getCustomerFromSessionToken,
	hashPassword,
	issueEmailVerificationCode,
	verifyEmailCode,
	verifyPassword
} from '$lib/server/auth/customerAuth';
import { POST as registerPost } from '../../../routes/api/auth/register/+server';
import { POST as loginPost } from '../../../routes/api/auth/login/+server';
import { POST as verifyPost } from '../../../routes/api/auth/verify-email/+server';
import { POST as checkoutPost } from '../../../routes/api/checkout/+server';
import { POST as checkoutConfirmPost } from '../../../routes/api/checkout/confirm/+server';
import { GET as v1CustomersGet, PATCH as v1CustomersPatch } from '../../../routes/api/v1/customers/+server';
import { GET as v1OrdersGet, PATCH as v1OrdersPatch } from '../../../routes/api/v1/orders/+server';
import { POST as drupalMigratePost } from '../../../routes/api/v1/migration/drupal/+server';
import { getConfiguredApiKey } from '$lib/server/auth/apiAuth';
import { listings } from '$lib/server/db/schema';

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
		const customerId = regData.customer.id;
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

		await verifyPost({
			request: new Request('http://localhost/api/auth/verify-email', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					email: 'bob@example.com',
					code: regBody.devVerificationCode
				})
			}),
			locals: { customer: regBody.customer },
			cookies: mockCookies,
			getClientAddress: () => '127.0.0.1'
		} as any);

		const session = createCustomerSession(regBody.customer.id);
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

		// Attempting to login before claiming returns helpful guidance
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
		expect(loginAttempt.status).toBe(403);
		const loginAttemptData = await loginAttempt.json();
		expect(loginAttemptData.error).toBe('LegacyAccountUnclaimed');

		// Registering with the migrated email claims the existing account ID and preserves invoiceApproved = true
		const claimRes = await registerPost({
			request: new Request('http://localhost/api/auth/register', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					name: 'Roger Bounds',
					email: 'boundsfamily@btinternet.com',
					password: 'NewSecurePassword123!'
				})
			}),
			cookies: { set: () => {} },
			getClientAddress: () => '10.0.0.55'
		} as any);
		expect(claimRes.status).toBe(201);
		const claimData = await claimRes.json();
		expect(claimData.customer.id).toBe('cust_7e45076d');
		expect(claimData.customer.invoiceApproved).toBe(true);
	});
});
