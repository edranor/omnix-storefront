// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { getDb, resetDbForTesting } from '$lib/server/db';
import { customers, customerSessions, listings } from '$lib/server/db/schema';
import {
	hashPassword,
	SESSION_COOKIE_NAME,
	sha256Hex,
	toSafeCustomer,
	verifyPassword
} from '$lib/server/auth/customerAuth';
import { GET as getRobots } from './robots.txt/+server';
import { GET as getSitemap } from './sitemap.xml/+server';
import { PATCH as patchAccount } from './api/account/+server';

describe('SEO routes (robots.txt, sitemap.xml) and account password change', () => {
	beforeEach(() => {
		resetDbForTesting();
	});

	it('serves robots.txt pointing to canonical sitemap.xml and disallowing private routes', async () => {
		const res = await getRobots({
			request: new Request('https://shop.example.co.uk/robots.txt')
		} as any);

		expect(res.status).toBe(200);
		expect(res.headers.get('content-type')).toContain('text/plain');
		const text = await res.text();
		expect(text).toContain('User-agent: *');
		expect(text).toContain('Disallow: /api/');
		expect(text).toContain('Disallow: /account');
		expect(text).toContain('Disallow: /checkout');
		expect(text).toContain('Sitemap: https://shop.example.co.uk/sitemap.xml');
	});

	it('serves sitemap.xml containing public pages and only ACTIVE listings', async () => {
		const db = getDb();
		const now = '2026-11-29T10:00:00.000Z';

		db.insert(listings)
			.values([
				{
					id: 'lst_active_1',
					inventoryItemId: 'inv_active_1',
					sku: 'COIN-1001',
					slug: '1902-sovereign-ef',
					status: 'ACTIVE',
					targetChannel: 'showcase',
					askingPrice: 450,
					currency: 'GBP',
					pricingJson: '{}',
					itemJson: '{}',
					createdAt: now,
					updatedAt: now
				},
				{
					id: 'lst_sold_1',
					inventoryItemId: 'inv_sold_1',
					sku: 'COIN-1002',
					slug: '1887-jubilee-crown-sold',
					status: 'SOLD',
					targetChannel: 'showcase',
					askingPrice: 120,
					currency: 'GBP',
					pricingJson: '{}',
					itemJson: '{}',
					createdAt: now,
					updatedAt: now
				}
			])
			.run();

		const res = await getSitemap({
			request: new Request('https://shop.example.co.uk/sitemap.xml')
		} as any);

		expect(res.status).toBe(200);
		expect(res.headers.get('content-type')).toContain('application/xml');
		const xml = await res.text();
		expect(xml).toContain('<loc>https://shop.example.co.uk/</loc>');
		expect(xml).toContain('<loc>https://shop.example.co.uk/privacy</loc>');
		expect(xml).toContain('<loc>https://shop.example.co.uk/item/1902-sovereign-ef</loc>');
		expect(xml).toContain('<lastmod>2026-11-29</lastmod>');
		expect(xml).not.toContain('1887-jubilee-crown-sold');
	});

	it('allows verified customers to change their password and revokes other sessions', async () => {
		const db = getDb();
		const now = new Date().toISOString();
		const expires = new Date(Date.now() + 86_400_000).toISOString();

		db.insert(customers)
			.values({
				id: 'cust_pw_1',
				email: 'collector@example.com',
				passwordHash: hashPassword('OldPassword123!'),
				name: 'Arthur Collector',
				phone: null,
				emailVerified: true,
				status: 'ACTIVE',
				invoiceRequested: false,
				invoiceApproved: false,
				abandonedLocksCount: 0,
				createdAt: now,
				updatedAt: now
			})
			.run();

		const currentToken = 'tok_current_device';
		const otherToken = 'tok_other_device';
		db.insert(customerSessions)
			.values([
				{
					id: 'sess_1',
					customerId: 'cust_pw_1',
					tokenHash: sha256Hex(currentToken),
					expiresAt: expires,
					createdAt: now
				},
				{
					id: 'sess_2',
					customerId: 'cust_pw_1',
					tokenHash: sha256Hex(otherToken),
					expiresAt: expires,
					createdAt: now
				}
			])
			.run();

		const customerRow = db.select().from(customers).where(eq(customers.id, 'cust_pw_1')).get()!;
		const mockCookies = {
			get: (name: string) => (name === SESSION_COOKIE_NAME ? currentToken : undefined)
		};

		// Wrong current password rejected
		const wrongRes = await patchAccount({
			request: new Request('http://localhost/api/account', {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					action: 'CHANGE_PASSWORD',
					currentPassword: 'WrongPassword!',
					newPassword: 'NewPassword456!'
				})
			}),
			locals: { customer: toSafeCustomer(customerRow) },
			cookies: mockCookies
		} as any);
		expect(wrongRes.status).toBe(403);

		// Short new password rejected
		const shortRes = await patchAccount({
			request: new Request('http://localhost/api/account', {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					action: 'CHANGE_PASSWORD',
					currentPassword: 'OldPassword123!',
					newPassword: 'short'
				})
			}),
			locals: { customer: toSafeCustomer(customerRow) },
			cookies: mockCookies
		} as any);
		expect(shortRes.status).toBe(400);

		// Valid password change succeeds and keeps only current session
		const okRes = await patchAccount({
			request: new Request('http://localhost/api/account', {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					action: 'CHANGE_PASSWORD',
					currentPassword: 'OldPassword123!',
					newPassword: 'NewPassword456!'
				})
			}),
			locals: { customer: toSafeCustomer(customerRow) },
			cookies: mockCookies
		} as any);
		expect(okRes.status).toBe(200);

		const updated = db.select().from(customers).where(eq(customers.id, 'cust_pw_1')).get()!;
		expect(verifyPassword('NewPassword456!', updated.passwordHash)).toBe(true);
		expect(verifyPassword('OldPassword123!', updated.passwordHash)).toBe(false);

		const remainingSessions = db
			.select()
			.from(customerSessions)
			.where(eq(customerSessions.customerId, 'cust_pw_1'))
			.all();
		expect(remainingSessions).toHaveLength(1);
		expect(remainingSessions[0].id).toBe('sess_1');
	});

	it('rate-limits excessive CHANGE_PASSWORD attempts with 429', async () => {
		const db = getDb();
		const now = new Date().toISOString();

		db.insert(customers)
			.values({
				id: 'cust_pw_rl',
				email: 'ratelimit@example.com',
				passwordHash: hashPassword('CorrectPass123!'),
				name: 'Rate Limit User',
				phone: null,
				emailVerified: true,
				status: 'ACTIVE',
				invoiceRequested: false,
				invoiceApproved: false,
				abandonedLocksCount: 0,
				createdAt: now,
				updatedAt: now
			})
			.run();

		const customerRow = db.select().from(customers).where(eq(customers.id, 'cust_pw_rl')).get()!;
		const mockCookies = { get: () => undefined };

		for (let i = 0; i < 10; i++) {
			const res = await patchAccount({
				request: new Request('http://localhost/api/account', {
					method: 'PATCH',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						action: 'CHANGE_PASSWORD',
						currentPassword: 'WrongPassword!',
						newPassword: 'NewPassword456!'
					})
				}),
				locals: { customer: toSafeCustomer(customerRow) },
				cookies: mockCookies
			} as any);
			expect(res.status).toBe(403);
		}

		const limitedRes = await patchAccount({
			request: new Request('http://localhost/api/account', {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					action: 'CHANGE_PASSWORD',
					currentPassword: 'CorrectPass123!',
					newPassword: 'NewPassword456!'
				})
			}),
			locals: { customer: toSafeCustomer(customerRow) },
			cookies: mockCookies
		} as any);
		expect(limitedRes.status).toBe(429);
	});
});
