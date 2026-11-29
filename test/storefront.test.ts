// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { describe, it, expect, beforeEach } from 'vitest';
import {
	DEFAULT_PAYMENT_METHODS,
	getDb,
	getPublicStorefrontConfigPayload,
	getStorefrontConfigPayload,
	resetDbForTesting
} from '$lib/server/db';
import {
	customerAddresses,
	customers,
	listings,
	orderItems,
	orders,
	syncEvents
} from '$lib/server/db/schema';
import { ImageStore } from '$lib/server/storage/ImageStore';
import { VaultStore } from '$lib/server/storage/VaultStore';
import {
	checkAuthRateLimit,
	clearAuthRateLimits,
	createCustomerSession,
	getCustomerFromSessionToken,
	hashPassword,
	hashPasswordAsync,
	releaseListingIfNoOtherActiveOrder,
	toSafeCustomer,
	verifyPassword,
	verifyPasswordAsync
} from '$lib/server/auth/customerAuth';
import { encryptPayload, decryptPayload } from '$lib/server/security/encryption';
import { renderInvoiceEmailHtml } from '$lib/server/invoicing';
import { getDevOutboxForEmail } from '$lib/server/email';
import { FlatRateShippingPlugin } from '$lib/server/plugins/shipping/FlatRateShippingPlugin';
import { DEFAULT_SHIPPING_RATES } from '$lib/server/plugins/types';
import { handle as serverHandle } from '../src/hooks.server';
import { POST as registerPost } from '../src/routes/api/auth/register/+server';
import { POST as loginPost } from '../src/routes/api/auth/login/+server';
import { POST as resendCodePost } from '../src/routes/api/auth/resend-code/+server';
import { POST as forgotPasswordPost } from '../src/routes/api/auth/forgot-password/+server';
import { GET as imageHashGet } from '../src/routes/api/v1/images/[hash]/+server';
import { getStorefrontHealthMetrics } from '$lib/server/metrics';
import { verifyBearerToken, verifyPulseBearerToken, getConfiguredApiKey, getConfiguredPulseApiKey } from '$lib/server/auth/apiAuth';
import { AdapterRegistry } from '$lib/server/adapters/AdapterRegistry';
import { ColnectAdapter } from '$lib/server/adapters/ColnectAdapter';
import { ShowcaseAdapter } from '$lib/server/adapters/ShowcaseAdapter';
import type { ListingPayload } from '$lib/server/adapters/StoreAdapter';
import { slugify } from '$lib/utils/slug';
import { compareNumismaticSections, getSectionGroupKey, groupSectionsByType } from '$lib/utils/numismatics';
import { computePriceFacets, PRESET_PRICE_TIERS, type PriceBandConfig } from '$lib/utils/priceBands';
import { PUT as storefrontPut } from '../src/routes/api/v1/storefront/+server';
import { GET as authKeysGet, POST as authKeysPost } from '../src/routes/api/v1/auth/keys/+server';
import { GET as healthGet } from '../src/routes/api/v1/health/+server';
import { GET as pulseHealthGet } from '../src/routes/api/v1/pulse/health/+server';
import { POST as batchPost } from '../src/routes/api/v1/listings/batch/+server';
import {
	DELETE as listingsDelete,
	GET as listingsGet,
	POST as listingsPost
} from '../src/routes/api/v1/listings/+server';
import { GET as listingByIdGet, PUT as listingByIdPut } from '../src/routes/api/v1/listings/[id]/+server';
import {
	DELETE as ordersDelete,
	GET as ordersGet,
	PATCH as ordersPatch,
	POST as ordersPost
} from '../src/routes/api/v1/orders/+server';
import {
	DELETE as customersDelete,
	GET as customersGet,
	PATCH as customersPatch,
	POST as customersPost
} from '../src/routes/api/v1/customers/+server';
import { GET as accountGet } from '../src/routes/api/account/+server';
import { POST as checkoutPost } from '../src/routes/api/checkout/+server';
import { POST as checkoutConfirmPost } from '../src/routes/api/checkout/confirm/+server';
import { POST as paypalCreatePost } from '../src/routes/api/checkout/paypal/create/+server';
import { PUT as vaultPut } from '../src/routes/api/v1/backup/vault/+server';
import { GET as vaultStatusGet } from '../src/routes/api/v1/backup/vault/status/+server';
import { GET as vaultLatestGet } from '../src/routes/api/v1/backup/vault/latest/+server';
import { POST as imagesPost } from '../src/routes/api/v1/images/+server';
import { POST as inquiriesPost } from '../src/routes/api/inquiries/+server';
import { POST as syncHeartbeatPost } from '../src/routes/api/v1/sync/heartbeat/+server';
import { GET as syncUpdatesGet } from '../src/routes/api/v1/sync/updates/+server';
import { load as itemPageLoad } from '../src/routes/item/[id]/+page.server';

describe('Omnix Storefront Core Specifications', () => {
	beforeEach(() => {
		resetDbForTesting();
		ImageStore.clearMemoryForTesting();
		VaultStore.clearForTesting();
	});

	describe('Database & Storefront Configuration', () => {
		it('initializes with default numismatic store configuration', () => {
			const config = getStorefrontConfigPayload();
			expect(config.branding.storeName).toBe('Omnix Storefront');
			expect(config.branding.themePreset).toBe('OMNIX_CLASSIC');
			expect(config.branding.accentColorHex).toBe('#1976D2');
			expect(config.contactPage.enableGeneralInquiryForm).toBe(true);
			expect(config.termsPage.requireTermsAcknowledgementOnInquiry).toBe(true);
			expect(config.aboutPage.headline).toContain('Omnix Storefront');
		});

		it('initializes a fresh installation with an empty catalog', () => {
			const db = getDb();
			const items = db.select().from(listings).all();
			expect(items).toHaveLength(0);
		});

		it('converts titles into clean, readable slugs', () => {
			expect(
				slugify('1902 Great Britain Edward VII Gold Sovereign - Matte Proof')
			).toBe('1902-great-britain-edward-vii-gold-sovereign-matte-proof');
			expect(
				slugify('1947 Bank of England £5 White Note (Peppiatt, London)')
			).toBe('1947-bank-of-england-pound-5-white-note-peppiatt-london');
		});
	});

	describe('Authentication & Webhook Security', () => {
		it('rejects unauthorized bearer tokens', () => {
			const unauthReq = new Request('http://localhost/api/v1/health');
			const result = verifyBearerToken(unauthReq);
			expect(result.valid).toBe(false);
			expect(result.errorResponse?.status).toBe(401);
		});

		it('accepts configured Bearer token', () => {
			const token = getConfiguredApiKey();
			const authReq = new Request('http://localhost/api/v1/health', {
				headers: { Authorization: `Bearer ${token}` }
			});
			const result = verifyBearerToken(authReq);
			expect(result.valid).toBe(true);
		});

		it('enforces strict separation between Storefront API key and Pulse API key', () => {
			const storefrontToken = 'omnix_sk_admin_secret_token_0123456789';
			const pulseToken = 'omnix_pk_pulse_read_only_token_0123456789';
			const prevPulseEnv = process.env.PULSE_API_KEY;
			delete process.env.PULSE_API_KEY;
			try {
				const env = { OMNIX_API_KEY: storefrontToken, PULSE_API_KEY: pulseToken };

				// Storefront auth accepts Storefront key and rejects Pulse key (401)
				const adminReqWithAdmin = new Request('http://localhost/api/v1/health', {
					headers: { Authorization: `Bearer ${storefrontToken}` }
				});
				expect(verifyBearerToken(adminReqWithAdmin, env).valid).toBe(true);

				const adminReqWithPulse = new Request('http://localhost/api/v1/health', {
					headers: { Authorization: `Bearer ${pulseToken}` }
				});
				const adminRejected = verifyBearerToken(adminReqWithPulse, env);
				expect(adminRejected.valid).toBe(false);
				expect(adminRejected.errorResponse?.status).toBe(401);

				// Pulse auth accepts Pulse key and rejects Storefront key (401)
				const pulseReqWithPulse = new Request('http://localhost/api/v1/pulse/health', {
					headers: { Authorization: `Bearer ${pulseToken}` }
				});
				expect(verifyPulseBearerToken(pulseReqWithPulse, env).valid).toBe(true);

				const pulseReqWithAdmin = new Request('http://localhost/api/v1/pulse/health', {
					headers: { Authorization: `Bearer ${storefrontToken}` }
				});
				const pulseRejected = verifyPulseBearerToken(pulseReqWithAdmin, env);
				expect(pulseRejected.valid).toBe(false);
				expect(pulseRejected.errorResponse?.status).toBe(401);

				// Pulse auth returns 503 when no Pulse key is provisioned yet
				const noPulseRes = verifyPulseBearerToken(pulseReqWithPulse, { OMNIX_API_KEY: storefrontToken });
				expect(noPulseRes.valid).toBe(false);
				expect(noPulseRes.errorResponse?.status).toBe(503);
			} finally {
				if (prevPulseEnv !== undefined) {
					process.env.PULSE_API_KEY = prevPulseEnv;
				} else {
					delete process.env.PULSE_API_KEY;
				}
			}
		});

		it('provisions encrypted Pulse key via /api/v1/auth/keys when missing, respects .env fallback, and scopes rotated Pulse key strictly to /api/v1/pulse/health', async () => {
			const adminKey = 'omnix_sk_admin_key_for_rotation_tests_0123456789';
			const prevPulseEnv = process.env.PULSE_API_KEY;
			delete process.env.PULSE_API_KEY;
			try {
				// 1. When .env provides PULSE_API_KEY and DB is NULL, GET returns env fallback without writing DB
				const envWithPulse = { OMNIX_API_KEY: adminKey, PULSE_API_KEY: 'env_pulse_fallback_token_0123456789' };
				const envGetRes = await authKeysGet({
					request: new Request('http://localhost/api/v1/auth/keys?ensurePulseKey=true', {
						headers: { Authorization: `Bearer ${adminKey}` }
					}),
					url: new URL('http://localhost/api/v1/auth/keys?ensurePulseKey=true'),
					platform: { env: envWithPulse }
				} as any);
				expect(envGetRes.status).toBe(200);
				const envGetBody = await envGetRes.json();
				expect(envGetBody.pulseApiKey).toBe('env_pulse_fallback_token_0123456789');
				expect(envGetBody.pulseKeySource).toBe('env');
				expect(envGetBody.storefrontKeySource).toBe('env');

				// 2. When neither DB nor .env has PULSE_API_KEY, ensurePulseKey=true provisions an encrypted DB key
				const envWithoutPulse = { OMNIX_API_KEY: adminKey };
				const provGetRes = await authKeysGet({
					request: new Request('http://localhost/api/v1/auth/keys?ensurePulseKey=true', {
						headers: { Authorization: `Bearer ${adminKey}` }
					}),
					url: new URL('http://localhost/api/v1/auth/keys?ensurePulseKey=true'),
					platform: { env: envWithoutPulse }
				} as any);
				expect(provGetRes.status).toBe(200);
				const provBody = await provGetRes.json();
				expect(provBody.pulseApiKey).toMatch(/^omnix_pk_[0-9a-f]{64}$/);
				expect(provBody.pulseKeySource).toBe('database');

				// 3. Provisioned Pulse key succeeds (200) on GET /api/v1/pulse/health
				const pulseHealthRes = await pulseHealthGet({
					request: new Request('http://localhost/api/v1/pulse/health', {
						headers: { Authorization: `Bearer ${provBody.pulseApiKey}` }
					}),
					url: new URL('http://localhost/api/v1/pulse/health'),
					platform: { env: envWithoutPulse }
				} as any);
				expect(pulseHealthRes.status).toBe(200);

				// 4. Provisioned Pulse key is rejected (401) on GET /api/v1/health, /api/v1/auth/keys, and other admin endpoints
				const pulseOnAdminHealth = await healthGet({
					request: new Request('http://localhost/api/v1/health', {
						headers: { Authorization: `Bearer ${provBody.pulseApiKey}` }
					}),
					url: new URL('http://localhost/api/v1/health'),
					platform: { env: envWithoutPulse }
				} as any);
				expect(pulseOnAdminHealth.status).toBe(401);

				const adminOnAdminHealth = await healthGet({
					request: new Request('http://localhost/api/v1/health', {
						headers: { Authorization: `Bearer ${adminKey}` }
					}),
					url: new URL('http://localhost/api/v1/health'),
					platform: { env: envWithoutPulse }
				} as any);
				expect(adminOnAdminHealth.status).toBe(200);

				const adminOnPulseHealth = await pulseHealthGet({
					request: new Request('http://localhost/api/v1/pulse/health', {
						headers: { Authorization: `Bearer ${adminKey}` }
					}),
					url: new URL('http://localhost/api/v1/pulse/health'),
					platform: { env: envWithoutPulse }
				} as any);
				expect(adminOnPulseHealth.status).toBe(401);

				const pulseAdminAttempt = await authKeysGet({
					request: new Request('http://localhost/api/v1/auth/keys', {
						headers: { Authorization: `Bearer ${provBody.pulseApiKey}` }
					}),
					url: new URL('http://localhost/api/v1/auth/keys'),
					platform: { env: envWithoutPulse }
				} as any);
				expect(pulseAdminAttempt.status).toBe(401);

				const standardEndpointVerify = verifyBearerToken(
					new Request('http://localhost/api/v1/storefront', {
						headers: { Authorization: `Bearer ${provBody.pulseApiKey}` }
					}),
					envWithoutPulse
				);
				expect(standardEndpointVerify.valid).toBe(false);

				// 5. Rotating Pulse key immediately invalidates previous Pulse key (401) and authorizes new key (200)
				const rotatePulseRes = await authKeysPost({
					request: new Request('http://localhost/api/v1/auth/keys', {
						method: 'POST',
						headers: {
							Authorization: `Bearer ${adminKey}`,
							'Content-Type': 'application/json'
						},
						body: JSON.stringify({ target: 'pulse' })
					}),
					platform: { env: envWithoutPulse }
				} as any);
				expect(rotatePulseRes.status).toBe(200);
				const rotatePulseBody = await rotatePulseRes.json();
				const rotatedPulseKey = rotatePulseBody.pulseApiKey as string;
				expect(rotatedPulseKey).toMatch(/^omnix_pk_[0-9a-f]{64}$/);
				expect(rotatedPulseKey).not.toBe(provBody.pulseApiKey);
				expect(getConfiguredPulseApiKey(envWithoutPulse)).toBe(rotatedPulseKey);

				const oldPulseHealth = await pulseHealthGet({
					request: new Request('http://localhost/api/v1/pulse/health', {
						headers: { Authorization: `Bearer ${provBody.pulseApiKey}` }
					}),
					url: new URL('http://localhost/api/v1/pulse/health'),
					platform: { env: envWithoutPulse }
				} as any);
				expect(oldPulseHealth.status).toBe(401);

				const newPulseHealth = await pulseHealthGet({
					request: new Request('http://localhost/api/v1/pulse/health', {
						headers: { Authorization: `Bearer ${rotatedPulseKey}` }
					}),
					url: new URL('http://localhost/api/v1/pulse/health'),
					platform: { env: envWithoutPulse }
				} as any);
				expect(newPulseHealth.status).toBe(200);

				// 6. Rotating Storefront key replaces .env admin key immediately
				const rotateAdminRes = await authKeysPost({
					request: new Request('http://localhost/api/v1/auth/keys', {
						method: 'POST',
						headers: {
							Authorization: `Bearer ${adminKey}`,
							'Content-Type': 'application/json'
						},
						body: JSON.stringify({ target: 'storefront' })
					}),
					platform: { env: envWithoutPulse }
				} as any);
				expect(rotateAdminRes.status).toBe(200);
				const rotateAdminBody = await rotateAdminRes.json();
				const newAdminKey = rotateAdminBody.storefrontApiKey as string;
				expect(newAdminKey).toMatch(/^omnix_sk_[0-9a-f]{64}$/);
				expect(getConfiguredApiKey(envWithoutPulse)).toBe(newAdminKey);

				// Old fallback key is now rejected, new DB key is accepted
				const oldKeyCheck = verifyBearerToken(
					new Request('http://localhost/api/v1/auth/keys', {
						headers: { Authorization: `Bearer ${adminKey}` }
					}),
					envWithoutPulse
				);
				expect(oldKeyCheck.valid).toBe(false);

				const newKeyCheck = await authKeysGet({
					request: new Request('http://localhost/api/v1/auth/keys', {
						headers: { Authorization: `Bearer ${newAdminKey}` }
					}),
					url: new URL('http://localhost/api/v1/auth/keys'),
					platform: { env: envWithoutPulse }
				} as any);
				expect(newKeyCheck.status).toBe(200);
				const newKeyStatus = await newKeyCheck.json();
				expect(newKeyStatus.storefrontKeySource).toBe('database');
				expect(newKeyStatus.pulseApiKey).toBe(rotatedPulseKey);
			} finally {
				if (prevPulseEnv !== undefined) {
					process.env.PULSE_API_KEY = prevPulseEnv;
				} else {
					delete process.env.PULSE_API_KEY;
				}
			}
		});
	});

	describe('Content-Addressed Image Store (SHA-256)', () => {
		it('stores and retrieves binary images keyed by SHA-256 hash', () => {
			const sampleBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new TextEncoder().encode('Test coin obverse image')]);
			const stored = ImageStore.storeImage(sampleBytes, 'image/jpeg');

			expect(stored.sha256Hash).toMatch(/^[0-9a-f]{64}$/);
			expect(stored.sizeBytes).toBe(sampleBytes.byteLength);

			const missing = ImageStore.checkMissingHashes([stored.sha256Hash, '0000000000000000000000000000000000000000000000000000000000000000']);
			expect(missing).toEqual(['0000000000000000000000000000000000000000000000000000000000000000']);

			const retrieved = ImageStore.getImage(stored.sha256Hash);
			expect(retrieved).not.toBeNull();
			expect(retrieved!.data).toEqual(sampleBytes);
		});
	});

	describe('Adapter Registry & Capabilities Discovery', () => {
		it('registers adapters: Colnect, Showcase', async () => {
			const caps = await AdapterRegistry.getAllCapabilities();
			const adapterIds = caps.map((c) => c.adapterId);
			expect(adapterIds).not.toContain('ebay');
			expect(adapterIds).toContain('colnect');
			expect(adapterIds).toContain('showcase');
		});

		it('declares capability features and specifics constraints accurately', async () => {
			const colnect = AdapterRegistry.getAdapter('colnect');
			const showcase = AdapterRegistry.getAdapter('showcase');

			const colnectCaps = await colnect!.provides();
			expect(colnectCaps.requiredDataSource).toBe('COLNECT');
			expect(colnectCaps.features).toContain('CATALOG_TIED_LISTING');

			const showcaseCaps = await showcase!.provides();
			expect(showcaseCaps.features).toContain('BUYER_INQUIRY');
		});
	});

	describe('Publishing Listings & External Syndication', () => {
		const sampleCoinPayload: ListingPayload = {
			inventoryItemId: 'inv_8f92a1c0-4b3d-4e1a-9c2b-112233445566',
			targetChannel: 'ebay',
			pricing: {
				askingPrice: 485.0,
				currency: 'GBP',
				listingFormat: 'FIXED_PRICE',
				bestOffer: {
					enabled: true,
					autoAcceptPrice: 465.0,
					minimumOfferPrice: 440.0
				}
			},
			item: {
				title: '1902 Great Britain Edward VII Gold Sovereign - Matte Proof',
				categoryCode: 'COINS',
				countryCode: 'GB',
				countryName: 'Great Britain',
				issueYear: 1902,
				faceValue: '1 Sovereign',
				conditionCode: 'PF62',
				conditionName: 'Proof 62',
				certification: {
					service: 'PCGS',
					certNumber: '45891203',
					grade: 'PR62'
				},
				catalogReferences: [{ publisher: 'KM', code: '805' }],
				dataSource: {
					provider: 'COLNECT',
					externalId: '149823'
				},
				attributes: {
					metal: 'Gold (.917)',
					weightGrams: 7.988
				}
			}
		};

		it('publishes catalog-anchored listing through ColnectAdapter', async () => {
			const colnect = new ColnectAdapter();
			const result = await colnect.publishListing(sampleCoinPayload);
			expect(result.channel).toBe('colnect');
			expect(result.externalListingId).toBe('cln_149823');
			expect(result.externalUrl).toBe('https://colnect.com/en/coins/coin/149823');
		});

		it('rejects Colnect listing without valid COLNECT externalId', async () => {
			const colnect = new ColnectAdapter();
			const invalidPayload = {
				...sampleCoinPayload,
				item: { ...sampleCoinPayload.item, dataSource: undefined }
			};
			await expect(colnect.publishListing(invalidPayload)).rejects.toThrow(/requires item.dataSource/);
		});

		it('publishes direct showcase inquiry listing with canonical derived slug', async () => {
			const showcase = new ShowcaseAdapter();
			const result = await showcase.publishListing({
				...sampleCoinPayload,
				targetChannel: 'showcase'
			});
			expect(result.channel).toBe('showcase');
			expect(result.externalUrl).toContain(
				'/item/great-britain-1-sovereign-1902'
			);
		});

		it('supports updating listing to RESERVED status', async () => {
			const showcase = new ShowcaseAdapter();
			const result = await showcase.updateListing('lst_test123', {
				...sampleCoinPayload,
				targetChannel: 'showcase',
				status: 'RESERVED'
			});
			expect(result.channel).toBe('showcase');
			expect(result.externalUrl).toContain('/item/great-britain-1-sovereign-1902');
		});
	});

	describe('24/7 Sentinel Queue & Webhook Order Processing', () => {
		it('queues direct collector inquiry with terms acknowledgement', () => {
			const event = ShowcaseAdapter.createInquiryEvent({
				inventoryItemId: 'inv_8f92a1c0-4b3d-4e1a-9c2b-112233445566',
				senderName: 'Arthur Pendelton',
				senderEmail: 'arthur@example.co.uk',
				message: 'Would you accept £460 cash at the London Coin Fair?',
				termsAccepted: true
			});

			expect(event.eventId).toMatch(/^evt_[0-9A-Z]{26}$/);
			expect(event.type).toBe('INQUIRY_RECEIVED');
			expect(event.inquiryDetails?.senderName).toBe('Arthur Pendelton');
		});
	});

	describe('Atomic Batch Publishing API (/api/v1/listings/batch)', () => {
		it('publishes multiple listings atomically in a single transaction', async () => {
			const token = getConfiguredApiKey();
			const items: ListingPayload[] = [
				{
					inventoryItemId: 'inv_batch_1',
					targetChannel: 'showcase',
					pricing: { askingPrice: 15.0, currency: 'GBP', listingFormat: 'FIXED_PRICE' },
					item: { title: '1937 Great Britain Crown', categoryCode: 'COINS', countryCode: 'GB', countryName: 'Great Britain' }
				},
				{
					inventoryItemId: 'inv_batch_2',
					targetChannel: 'showcase',
					pricing: { askingPrice: 25.0, currency: 'GBP', listingFormat: 'FIXED_PRICE' },
					item: { title: '1951 Festival of Britain Crown', categoryCode: 'COINS', countryCode: 'GB', countryName: 'Great Britain' }
				}
			];

			const req = new Request('http://localhost/api/v1/listings/batch', {
				method: 'POST',
				headers: {
					Authorization: `Bearer ${token}`,
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({ listings: items })
			});

			const response = await batchPost({
				request: req,
				platform: undefined,
				cookies: {} as any,
				fetch: {} as any,
				getClientAddress: () => '127.0.0.1',
				locals: {} as any,
				params: {},
				route: { id: '/api/v1/listings/batch' },
				url: new URL('http://localhost/api/v1/listings/batch'),
				setHeaders: () => {},
				isDataRequest: false,
				isSubRequest: false
			} as any);

			expect(response.status).toBe(200);
			const data = await response.json();
			expect(data.total).toBe(2);
			expect(data.successful).toBe(2);
			expect(data.failed).toBe(0);
			expect(data.results.length).toBe(2);
			expect(data.results[0].slug).toBe('1937-great-britain-crown');
			expect(data.results[1].slug).toBe('1951-festival-of-britain-crown');

			const db = getDb();
			const inDb = db.select().from(listings).all();
			expect(inDb.some((r) => r.inventoryItemId === 'inv_batch_1')).toBe(true);
			expect(inDb.some((r) => r.inventoryItemId === 'inv_batch_2')).toBe(true);
		});

		it('handles duplicate inventoryItemId and invalid askingPrice in batch without aborting valid items', async () => {
			const token = getConfiguredApiKey();
			const res = await batchPost({
				request: new Request('http://localhost/api/v1/listings/batch', {
					method: 'POST',
					headers: {
						Authorization: `Bearer ${token}`,
						'Content-Type': 'application/json'
					},
					body: JSON.stringify({
						listings: [
							{
								inventoryItemId: 'inv_dup_batch',
								targetChannel: 'showcase',
								status: 'QUEUED',
								pricing: { askingPrice: 12, currency: 'GBP', listingFormat: 'FIXED_PRICE' },
								item: { title: 'Valid Queued Coin', categoryCode: 'COINS', countryCode: 'GB' }
							},
							{
								inventoryItemId: 'inv_dup_batch',
								targetChannel: 'showcase',
								pricing: { askingPrice: 15, currency: 'GBP', listingFormat: 'FIXED_PRICE' },
								item: { title: 'Duplicate Coin', categoryCode: 'COINS', countryCode: 'GB' }
							},
							{
								inventoryItemId: 'inv_bad_price',
								targetChannel: 'showcase',
								pricing: { askingPrice: 'not-a-number', currency: 'GBP', listingFormat: 'FIXED_PRICE' },
								item: { title: 'Bad Price Coin', categoryCode: 'COINS', countryCode: 'GB' }
							}
						]
					})
				}),
				platform: undefined
			} as any);

			expect(res.status).toBe(200);
			const body = await res.json();
			expect(body.successful).toBe(1);
			expect(body.failed).toBe(2);
			expect(body.results[0].status).toBe('QUEUED');
		});
	});

	describe('Numismatic Section & Temporal Chronology Ordering', () => {
		it('sorts monarchs in historical chronological sequence', () => {
			const sections = [
				'Charles III',
				'Victoria',
				'Elizabeth II',
				'George V',
				'Edward VII',
				'George VI'
			];
			const sorted = [...sections].sort(compareNumismaticSections);
			expect(sorted).toEqual([
				'Victoria',
				'Edward VII',
				'George V',
				'George VI',
				'Elizabeth II',
				'Charles III'
			]);
		});

		it('places format and bulk lot categories at the end after monarchs', () => {
			const sections = [
				'Bulk Lots & Accumulations',
				'Proof & Mint Sets',
				'Victoria',
				'Elizabeth II'
			];
			const sorted = [...sections].sort(compareNumismaticSections);
			expect(sorted).toEqual([
				'Victoria',
				'Elizabeth II',
				'Proof & Mint Sets',
				'Bulk Lots & Accumulations'
			]);
		});

		it('sorts temporal date ranges chronologically by start year', () => {
			const sections = ['1982-2000 Decimal', '1966-1981 Decimal', '1910-1936 George V'];
			const sorted = [...sections].sort(compareNumismaticSections);
			expect(sorted).toEqual(['1910-1936 George V', '1966-1981 Decimal', '1982-2000 Decimal']);
		});

		it('groups sections into Reigns, Sets, and Bulk types', () => {
			const sections = [
				{ name: 'Victoria', count: 47 },
				{ name: 'Elizabeth II', count: 7064 },
				{ name: 'Proof & Mint Sets', count: 2 },
				{ name: 'Bulk Lots & Accumulations', count: 1 }
			];
			const grouped = groupSectionsByType(sections);
			expect(grouped.length).toBe(3);
			expect(grouped[0].key).toBe('monarchs');
			expect(grouped[0].label).toBe('Reigns & Eras');
			expect(grouped[0].items.map((i) => i.name)).toEqual(['Victoria', 'Elizabeth II']);

			expect(grouped[1].key).toBe('sets');
			expect(grouped[1].label).toBe('Proof & Mint Sets');
			expect(grouped[1].items.map((i) => i.name)).toEqual(['Proof & Mint Sets']);

			expect(grouped[2].key).toBe('bulk');
			expect(grouped[2].label).toBe('Bulk Lots & Accumulations');
			expect(grouped[2].items.map((i) => i.name)).toEqual(['Bulk Lots & Accumulations']);
		});
	});

	describe('Configurable Price Bands and Facets', () => {
		it('computes facets correctly for custom high-value / premium price bands', () => {
			const items = [
				{ askingPrice: 35 },
				{ askingPrice: 120 },
				{ askingPrice: 450 },
				{ askingPrice: 1250 },
				{ askingPrice: 3500 }
			];
			const customBands: PriceBandConfig[] = [
				{ label: 'Under £50', max: 50 },
				{ label: '£50 – £250', min: 50, max: 250 },
				{ label: '£250 – £1,000', min: 250, max: 1000 },
				{ label: 'Over £1,000', min: 1000 }
			];
			const facets = computePriceFacets(items, customBands);
			expect(facets).toEqual([
				{ label: 'Under £50', min: '', max: '50', count: 1 },
				{ label: '£50 – £250', min: '50', max: '250', count: 1 },
				{ label: '£250 – £1,000', min: '250', max: '1000', count: 1 },
				{ label: 'Over £1,000', min: '1000', max: '', count: 2 }
			]);
		});

		it('adapts price bands dynamically to high-value collections when no bands configured', () => {
			const highValueItems = [
				{ askingPrice: 45 },
				{ askingPrice: 350 },
				{ askingPrice: 1500 }
			];
			const facets = computePriceFacets(highValueItems, null);
			// Max price is 1500 (> 250), so it should dynamically adapt to PREMIUM bands
			expect(facets[0].label).toBe('Under £50');
			expect(facets[3].label).toBe('Over £1,000');
			expect(facets[3].count).toBe(1);
		});

		it('persists and retrieves configured price bands via Storefront API', async () => {
			const token = getConfiguredApiKey();
			const customBands: PriceBandConfig[] = [
				{ label: 'Under £10', max: 10 },
				{ label: '£10 – £50', min: 10, max: 50 },
				{ label: 'Over £50', min: 50 }
			];

			const putReq = new Request('http://localhost/api/v1/storefront', {
				method: 'PUT',
				headers: {
					Authorization: `Bearer ${token}`,
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({
					priceBands: customBands
				})
			});

			const response = await storefrontPut({
				request: putReq,
				platform: undefined
			} as any);

			expect(response.status).toBe(200);
			const updatedConfig = await response.json();
			expect(updatedConfig.priceBands).toEqual(customBands);

			// Verify direct DB reading
			const inDb = getStorefrontConfigPayload();
			expect(inDb.priceBands).toEqual(customBands);
		});

		it('provides default Royal Mail shipping rate options and Russia disclaimer and persists custom shippingRates', async () => {
			const initial = getStorefrontConfigPayload();
			expect(initial.shippingRates.options).toEqual([
				{ id: 'uk_1st', label: 'Royal Mail 1st Class (UK only)', amount: 1.25 },
				{ id: 'uk_signed', label: 'Royal Mail Signed For (UK only)', amount: 2.95 },
				{ id: 'europe', label: 'Royal Mail (Europe)', amount: 4.0 },
				{ id: 'row', label: 'Royal Mail (Rest of the World)', amount: 6.0 }
			]);
			expect(initial.shippingRates.restrictedDestinationNotice).toContain('Russia');

			const token = getConfiguredApiKey();
			const putReq = new Request('http://localhost/api/v1/storefront', {
				method: 'PUT',
				headers: {
					Authorization: `Bearer ${token}`,
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({
					shippingRates: {
						options: [
							{ id: 'uk_1st', label: 'Royal Mail 1st Class (UK only)', amount: 1.5 },
							{ id: 'europe', label: 'Royal Mail (Europe)', amount: 4.5 }
						],
						ukRate: 1.5,
						europeRate: 4.5,
						restOfWorldRate: 6.0,
						currency: 'GBP',
						restrictedDestinationNotice: 'Custom Russia postal notice'
					}
				})
			});

			const response = await storefrontPut({
				request: putReq,
				platform: undefined
			} as any);
			expect(response.status).toBe(200);
			const updated = await response.json();
			expect(updated.shippingRates.options.length).toBe(2);
			expect(updated.shippingRates.options[0].amount).toBe(1.5);
			expect(updated.shippingRates.restrictedDestinationNotice).toBe('Custom Russia postal notice');
		});
	});

	describe('Fulfillment Actions: Purchase / Request Hold vs. Ask Seller a Question', () => {
		it('places listing on RESERVED hold and emits ITEM_RESERVED sync event on PURCHASE request', async () => {
			const db = getDb();
			const now = new Date().toISOString();
			db.insert(listings)
				.values({
					id: 'lst_hold_test_1',
					inventoryItemId: 'inv_hold_test_1',
					slug: '1887-great-britain-crown-hold-test',
					sku: 'COIN-10001',
					status: 'ACTIVE',
					targetChannel: 'showcase',
					askingPrice: 125.0,
					currency: 'GBP',
					pricingJson: JSON.stringify({ askingPrice: 125.0, currency: 'GBP' }),
					itemJson: JSON.stringify({
						title: '1887 Great Britain Queen Victoria Silver Crown',
						categoryCode: 'COINS',
						countryCode: 'GB',
						countryName: 'Great Britain'
					}),
					createdAt: now,
					updatedAt: now
				})
				.run();

			const purchaseReq = new Request('http://localhost/api/inquiries', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					inventoryItemId: 'inv_hold_test_1',
					inquiryType: 'PURCHASE',
					senderName: 'Arthur Pendelton',
					senderEmail: 'arthur@example.co.uk',
					postalAddress: '10 Downing Street, London, SW1A 2AA, UK',
					paymentMethod: 'CHEQUE',
					shippingZone: 'uk_signed',
					agreedPrice: 125.0,
					postageAmount: 2.95,
					termsAccepted: true
				})
			});

			const res = await inquiriesPost({ request: purchaseReq } as any);
			expect(res.status).toBe(201);
			const body = await res.json();
			expect(body.success).toBe(true);
			expect(body.type).toBe('ITEM_RESERVED');
			expect(body.inquiryType).toBe('PURCHASE');
			expect(body.listingStatus).toBe('RESERVED');

			// Listing in DB is immediately RESERVED
			const updatedListing = db.select().from(listings).all().find((l) => l.inventoryItemId === 'inv_hold_test_1');
			expect(updatedListing?.status).toBe('RESERVED');

			// Verify sync event payload via /api/v1/sync/updates
			const token = getConfiguredApiKey();
			const syncReq = new Request('http://localhost/api/v1/sync/updates', {
				headers: { Authorization: `Bearer ${token}` }
			});
			const syncRes = await syncUpdatesGet({
				request: syncReq,
				platform: undefined,
				url: new URL('http://localhost/api/v1/sync/updates')
			} as any);
			const syncData = await syncRes.json();
			expect(syncData.events.length).toBe(1);
			const evt = syncData.events[0];
			expect(evt.type).toBe('ITEM_RESERVED');
			expect(evt.inventoryItemId).toBe('inv_hold_test_1');
			expect(evt.inquiryDetails).toMatchObject({
				senderName: 'Arthur Pendelton',
				senderEmail: 'arthur@example.co.uk',
				inquiryType: 'PURCHASE',
				shippingZone: 'uk_signed',
				agreedPrice: 125.0,
				postageAmount: 2.95,
				paymentMethod: 'CHEQUE',
				postalAddress: '10 Downing Street, London, SW1A 2AA, UK'
			});

			// Rejects duplicate purchase attempt while already RESERVED
			const duplicateRes = await inquiriesPost({
				request: new Request('http://localhost/api/inquiries', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						inventoryItemId: 'inv_hold_test_1',
						inquiryType: 'PURCHASE',
						senderName: 'Second Buyer',
						senderEmail: 'second@example.co.uk',
						postalAddress: '221B Baker Street, London',
						paymentMethod: 'BACS',
						shippingZone: 'uk_1st',
						termsAccepted: true
					})
				})
			} as any);
			expect(duplicateRes.status).toBe(409);
		});

		it('sends lightweight QUESTION inquiry without placing the item on hold', async () => {
			const db = getDb();
			const now = new Date().toISOString();
			db.insert(listings)
				.values({
					id: 'lst_question_test_1',
					inventoryItemId: 'inv_question_test_1',
					slug: '1902-great-britain-sovereign-question-test',
					sku: 'COIN-10002',
					status: 'ACTIVE',
					targetChannel: 'showcase',
					askingPrice: 485.0,
					currency: 'GBP',
					pricingJson: JSON.stringify({ askingPrice: 485.0, currency: 'GBP' }),
					itemJson: JSON.stringify({
						title: '1902 Great Britain Sovereign',
						categoryCode: 'COINS',
						countryCode: 'GB',
						countryName: 'Great Britain'
					}),
					createdAt: now,
					updatedAt: now
				})
				.run();

			const questionReq = new Request('http://localhost/api/inquiries', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					inventoryItemId: 'inv_question_test_1',
					inquiryType: 'QUESTION',
					senderName: 'Jane Collector',
					senderEmail: 'jane@example.co.uk',
					message: 'Does this sovereign have any edge knocks?',
					termsAccepted: true
				})
			});

			const res = await inquiriesPost({ request: questionReq } as any);
			expect(res.status).toBe(201);
			const body = await res.json();
			expect(body.type).toBe('INQUIRY_RECEIVED');
			expect(body.inquiryType).toBe('QUESTION');

			// Listing remains ACTIVE
			const row = db.select().from(listings).all().find((l) => l.inventoryItemId === 'inv_question_test_1');
			expect(row?.status).toBe('ACTIVE');
		});

		it('reserves all items in a multi-item bundle atomically and enforces minimumBundleValue', async () => {
			const db = getDb();
			const now = new Date().toISOString();

			// Insert 3 low-value coins (£2.00 each)
			for (let i = 1; i <= 3; i++) {
				db.insert(listings)
					.values({
						id: `lst_bundle_${i}`,
						inventoryItemId: `inv_bundle_${i}`,
						slug: `coin-bundle-${i}`,
						sku: `SKU-${i}`,
						status: 'ACTIVE',
						targetChannel: 'showcase',
						askingPrice: 2.0,
						currency: 'GBP',
						pricingJson: JSON.stringify({ askingPrice: 2.0, currency: 'GBP' }),
						itemJson: JSON.stringify({
							title: `Bundle Coin #${i}`,
							categoryCode: 'COINS',
							countryCode: 'GB',
							countryName: 'Great Britain'
						}),
						createdAt: now,
						updatedAt: now
					})
					.run();
			}

			// Attempt purchase with only 1 coin (£2.00 < default £5.00 minimumBundleValue) -> 400
			const underMinRes = await inquiriesPost({
				request: new Request('http://localhost/api/inquiries', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						inventoryItemId: 'inv_bundle_1',
						inquiryType: 'PURCHASE',
						senderName: 'Bundle Buyer',
						senderEmail: 'buyer@example.co.uk',
						postalAddress: '1 High Street, Oxford, UK',
						paymentMethod: 'BACS',
						shippingZone: 'uk_1st',
						agreedPrice: 2.0,
						postageAmount: 1.25,
						bundleItems: [
							{ inventoryItemId: 'inv_bundle_1', sku: 'SKU-1', title: 'Bundle Coin #1', askingPrice: 2.0 }
						],
						termsAccepted: true
					})
				})
			} as any);
			expect(underMinRes.status).toBe(400);

			// Now submit all 3 coins (£6.00 >= £5.00 minimumBundleValue) -> 201 and all 3 marked RESERVED
			const validBundleRes = await inquiriesPost({
				request: new Request('http://localhost/api/inquiries', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						inventoryItemId: 'inv_bundle_1',
						inquiryType: 'PURCHASE',
						senderName: 'Bundle Buyer',
						senderEmail: 'buyer@example.co.uk',
						postalAddress: '1 High Street, Oxford, UK',
						paymentMethod: 'BACS',
						shippingZone: 'uk_1st',
						agreedPrice: 6.0,
						postageAmount: 1.25,
						bundleItems: [
							{ inventoryItemId: 'inv_bundle_1', sku: 'SKU-1', title: 'Bundle Coin #1', askingPrice: 2.0 },
							{ inventoryItemId: 'inv_bundle_2', sku: 'SKU-2', title: 'Bundle Coin #2', askingPrice: 2.0 },
							{ inventoryItemId: 'inv_bundle_3', sku: 'SKU-3', title: 'Bundle Coin #3', askingPrice: 2.0 }
						],
						termsAccepted: true
					})
				})
			} as any);
			expect(validBundleRes.status).toBe(201);

			const allListings = db.select().from(listings).all();
			expect(allListings.find((l) => l.inventoryItemId === 'inv_bundle_1')?.status).toBe('RESERVED');
			expect(allListings.find((l) => l.inventoryItemId === 'inv_bundle_2')?.status).toBe('RESERVED');
			expect(allListings.find((l) => l.inventoryItemId === 'inv_bundle_3')?.status).toBe('RESERVED');

			// Verify DELETE /api/v1/listings?purge=true clears all listings
			const token = getConfiguredApiKey();
			const purgeRes = await listingsDelete({
				request: new Request('http://localhost/api/v1/listings?purge=true', {
					method: 'DELETE',
					headers: { Authorization: `Bearer ${token}` }
				}),
				url: new URL('http://localhost/api/v1/listings?purge=true')
			} as any);
			expect(purgeRes.status).toBe(200);
			const purgeData = await purgeRes.json();
			expect(purgeData.status).toBe('PURGED');
			expect(purgeData.clearedCount).toBe(3);
			expect(db.select().from(listings).all().length).toBe(0);
		});

		it('optionally flushes orders when purgeOrders=true is passed', async () => {
			const db = getDb();
			const token = getConfiguredApiKey();

			// Insert a test order and order item
			db.insert(orders)
				.values({
					id: 'ord_test_purge_1',
					orderNumber: 'ORD-TEST-PURGE-1',
					customerId: 'cust_1',
					customerEmail: 'test@example.com',
					customerName: 'Test Customer',
					status: 'PAID',
					paymentMethod: 'INVOICE',
					subtotalAmount: 10.0,
					shippingOptionId: 'std',
					shippingLabel: 'Standard',
					shippingAmount: 2.0,
					totalAmount: 12.0,
					shippingAddressJson: '{}',
					createdAt: new Date().toISOString(),
					updatedAt: new Date().toISOString()
				})
				.run();

			db.insert(orderItems)
				.values({
					id: 'item_test_purge_1',
					orderId: 'ord_test_purge_1',
					inventoryItemId: 'inv_1',
					title: 'Test Coin',
					price: 10.0
				})
				.run();

			expect(db.select().from(orders).all().length).toBe(1);
			expect(db.select().from(orderItems).all().length).toBe(1);

			// Call DELETE /api/v1/listings?purge=true&purgeOrders=true
			const purgeRes = await listingsDelete({
				request: new Request('http://localhost/api/v1/listings?purge=true&purgeOrders=true', {
					method: 'DELETE',
					headers: { Authorization: `Bearer ${token}` }
				}),
				url: new URL('http://localhost/api/v1/listings?purge=true&purgeOrders=true')
			} as any);

			expect(purgeRes.status).toBe(200);
			const purgeData = await purgeRes.json();
			expect(purgeData.status).toBe('PURGED');
			expect(purgeData.clearedOrdersCount).toBe(1);
			expect(db.select().from(orders).all().length).toBe(0);
			expect(db.select().from(orderItems).all().length).toBe(0);
		});

		it('allows flushing orders directly via DELETE /api/v1/orders?purge=true', async () => {
			const db = getDb();
			const token = getConfiguredApiKey();

			db.insert(orders)
				.values({
					id: 'ord_direct_1',
					orderNumber: 'ORD-DIRECT-1',
					customerId: 'cust_1',
					customerEmail: 'test@example.com',
					customerName: 'Test Customer',
					status: 'DISPATCHED',
					paymentMethod: 'PAYPAL',
					subtotalAmount: 5.0,
					shippingOptionId: 'std',
					shippingLabel: 'Standard',
					shippingAmount: 1.0,
					totalAmount: 6.0,
					shippingAddressJson: '{}',
					createdAt: new Date().toISOString(),
					updatedAt: new Date().toISOString()
				})
				.run();

			expect(db.select().from(orders).all().length).toBe(1);

			const delRes = await ordersDelete({
				request: new Request('http://localhost/api/v1/orders?purge=true', {
					method: 'DELETE',
					headers: { Authorization: `Bearer ${token}` }
				}),
				url: new URL('http://localhost/api/v1/orders?purge=true')
			} as any);

			expect(delRes.status).toBe(200);
			const delData = await delRes.json();
			expect(delData.status).toBe('PURGED');
			expect(delData.clearedOrdersCount).toBe(1);
			expect(db.select().from(orders).all().length).toBe(0);
		});

		it('optionally flushes customers when purgeCustomers=true is passed', async () => {
			const db = getDb();
			const token = getConfiguredApiKey();

			db.insert(customers)
				.values({
					id: 'cust_purge_1',
					email: 'purge@example.com',
					passwordHash: 'hash',
					name: 'Purge User',
					createdAt: new Date().toISOString(),
					updatedAt: new Date().toISOString()
				})
				.run();

			db.insert(customerAddresses)
				.values({
					id: 'addr_purge_1',
					customerId: 'cust_purge_1',
					recipientName: 'Purge User',
					line1: '1 High St',
					city: 'London',
					postcode: 'SW1A 1AA',
					createdAt: new Date().toISOString(),
					updatedAt: new Date().toISOString()
				})
				.run();

			expect(db.select().from(customers).all().length).toBe(1);
			expect(db.select().from(customerAddresses).all().length).toBe(1);

			const purgeRes = await listingsDelete({
				request: new Request('http://localhost/api/v1/listings?purge=true&purgeCustomers=true', {
					method: 'DELETE',
					headers: { Authorization: `Bearer ${token}` }
				}),
				url: new URL('http://localhost/api/v1/listings?purge=true&purgeCustomers=true')
			} as any);

			expect(purgeRes.status).toBe(200);
			const purgeData = await purgeRes.json();
			expect(purgeData.status).toBe('PURGED');
			expect(purgeData.clearedCustomersCount).toBe(1);
			expect(db.select().from(customers).all().length).toBe(0);
			expect(db.select().from(customerAddresses).all().length).toBe(0);
		});

		it('allows flushing customers directly via DELETE /api/v1/customers?purge=true', async () => {
			const db = getDb();
			const token = getConfiguredApiKey();

			db.insert(customers)
				.values({
					id: 'cust_direct_1',
					email: 'direct@example.com',
					passwordHash: 'hash',
					name: 'Direct User',
					createdAt: new Date().toISOString(),
					updatedAt: new Date().toISOString()
				})
				.run();

			expect(db.select().from(customers).all().length).toBe(1);

			const delRes = await customersDelete({
				request: new Request('http://localhost/api/v1/customers?purge=true', {
					method: 'DELETE',
					headers: { Authorization: `Bearer ${token}` }
				}),
				url: new URL('http://localhost/api/v1/customers?purge=true')
			} as any);

			expect(delRes.status).toBe(200);
			const delData = await delRes.json();
			expect(delData.status).toBe('PURGED');
			expect(delData.clearedCustomersCount).toBe(1);
			expect(db.select().from(customers).all().length).toBe(0);
		});

		it('returns inquiryDetails for sync events with either nested or flat payloads', async () => {
			const db = getDb();
			db.delete(syncEvents).run();

			// Event with nested inquiryDetails
			db.insert(syncEvents)
				.values({
					eventId: 'evt_nested_1',
					timestamp: new Date().toISOString(),
					type: 'INQUIRY_RECEIVED',
					inventoryItemId: 'inv_nested_1',
					channel: 'showcase',
					payloadJson: JSON.stringify({
						inquiryDetails: {
							orderNumber: 'ORD-NESTED-1',
							senderName: 'Nested Buyer',
							orderStatus: 'PAID'
						}
					})
				})
				.run();

			// Event with flat payload (legacy or raw order)
			db.insert(syncEvents)
				.values({
					eventId: 'evt_flat_2',
					timestamp: new Date().toISOString(),
					type: 'INQUIRY_RECEIVED',
					inventoryItemId: 'inv_flat_2',
					channel: 'showcase',
					payloadJson: JSON.stringify({
						orderNumber: 'ORD-FLAT-2',
						senderName: 'Flat Buyer',
						orderStatus: 'PAID'
					})
				})
				.run();

			const token = getConfiguredApiKey();
			const syncRes = await syncUpdatesGet({
				request: new Request('http://localhost/api/v1/sync/updates', {
					headers: { Authorization: `Bearer ${token}` }
				}),
				platform: undefined,
				url: new URL('http://localhost/api/v1/sync/updates')
			} as any);

			const syncData = await syncRes.json();
			expect(syncData.events.length).toBe(2);
			const nestedEvt = syncData.events.find((e: any) => e.eventId === 'evt_nested_1');
			const flatEvt = syncData.events.find((e: any) => e.eventId === 'evt_flat_2');
			expect(nestedEvt.inquiryDetails?.orderNumber).toBe('ORD-NESTED-1');
			expect(nestedEvt.inquiryDetails?.senderName).toBe('Nested Buyer');
			expect(flatEvt.inquiryDetails?.orderNumber).toBe('ORD-FLAT-2');
			expect(flatEvt.inquiryDetails?.senderName).toBe('Flat Buyer');
		});

		it('omits passwordHash on GET /api/v1/customers while restoring customers + addresses + orders via POST', async () => {
			const db = getDb();
			const token = getConfiguredApiKey();
			const now = new Date().toISOString();

			// Restore 2 customers (one with scrypt hash + address, one without passwordHash)
			const custPostRes = await customersPost({
				request: new Request('http://localhost/api/v1/customers', {
					method: 'POST',
					headers: {
						'Content-Type': 'application/json',
						Authorization: `Bearer ${token}`
					},
					body: JSON.stringify({
						customers: [
							{
								id: 'cust_restored_1',
								email: 'Collector@Example.com',
								passwordHash: 'scrypt:abc123salt:deadbeefhash',
								name: 'Alice Collector',
								phone: '+44 7700 900123',
								emailVerified: true,
								status: 'ACTIVE',
								invoiceRequested: true,
								invoiceApproved: true,
								abandonedLockCount: 2,
								notes: 'VIP banknote buyer',
								createdAt: now,
								updatedAt: now,
								addresses: [
									{
										id: 'addr_restored_1',
										customerId: 'cust_restored_1',
										label: 'Vault',
										recipientName: 'Alice Collector',
										line1: '10 Threadneedle St',
										city: 'London',
										postcode: 'EC2R 8AH',
										countryCode: 'GB',
										countryName: 'United Kingdom',
										isDefault: true,
										createdAt: now,
										updatedAt: now
									}
								]
							},
							{
								id: 'cust_restored_2',
								email: 'nopass@example.com',
								name: 'Legacy User'
							}
						]
					})
				}),
				platform: undefined
			} as any);

			expect(custPostRes.status).toBe(200);
			const custPostData = await custPostRes.json();
			expect(custPostData.upsertedCount).toBe(2);
			expect(custPostData.addressCount).toBe(1);

			const custGetRes = await customersGet({
				request: new Request('http://localhost/api/v1/customers', {
					headers: { Authorization: `Bearer ${token}` }
				}),
				platform: undefined
			} as any);
			expect(custGetRes.status).toBe(200);
			expect(custGetRes.headers.get('Cache-Control')).toBe('no-store');
			const custGetData = await custGetRes.json();
			expect(custGetData.customers).toHaveLength(2);

			const alice = custGetData.customers.find((c: any) => c.id === 'cust_restored_1');
			expect(alice.email).toBe('collector@example.com');
			expect(alice.passwordHash).toBeUndefined();
			expect(alice.hasPassword).toBe(true);
			expect(alice.abandonedLockCount).toBe(2);
			expect(alice.invoiceApproved).toBe(true);
			expect(alice.addresses).toHaveLength(1);
			expect(alice.addresses[0].postcode).toBe('EC2R 8AH');

			const legacy = custGetData.customers.find((c: any) => c.id === 'cust_restored_2');
			expect(legacy.passwordHash).toBeUndefined();
			expect(legacy.hasPassword).toBe(false);

			const legacyDbRow = db.select().from(customers).all().find((c) => c.id === 'cust_restored_2');
			expect(legacyDbRow?.passwordHash).toMatch(/^!disabled:/);

			// Upserting again without passwordHash must preserve existing scrypt hash
			const custPreserveRes = await customersPost({
				request: new Request('http://localhost/api/v1/customers', {
					method: 'POST',
					headers: {
						'Content-Type': 'application/json',
						Authorization: `Bearer ${token}`
					},
					body: JSON.stringify({
						customers: [
							{
								id: 'cust_restored_1',
								email: 'collector@example.com',
								name: 'Alice Updated'
							}
						]
					})
				}),
				platform: undefined
			} as any);
			expect(custPreserveRes.status).toBe(200);
			const preservedRow = db.select().from(customers).all().find((c) => c.id === 'cust_restored_1');
			expect(preservedRow?.passwordHash).toBe('scrypt:abc123salt:deadbeefhash');
			expect(preservedRow?.name).toBe('Alice Updated');

			// Restore orders with tax and line items
			const ordPostRes = await ordersPost({
				request: new Request('http://localhost/api/v1/orders', {
					method: 'POST',
					headers: {
						'Content-Type': 'application/json',
						Authorization: `Bearer ${token}`
					},
					body: JSON.stringify({
						orders: [
							{
								id: 'ord_restored_1',
								orderNumber: 'ORD-2026-0099',
								customerId: 'cust_restored_1',
								customerEmail: 'collector@example.com',
								customerName: 'Alice Updated',
								status: 'DISPATCHED',
								paymentMethod: 'STRIPE',
								paymentReference: 'pi_test_123',
								subtotalAmount: 100.0,
								shippingOptionId: 'special',
								shippingLabel: 'Royal Mail Special Delivery',
								shippingAmount: 9.95,
								taxAmount: 20.0,
								taxLabel: 'UK VAT (20%)',
								totalAmount: 129.95,
								currency: 'GBP',
								shippingAddressJson: JSON.stringify({ line1: '10 Threadneedle St', postcode: 'EC2R 8AH' }),
								trackingNumber: 'RM123456789GB',
								paidAt: now,
								dispatchedAt: now,
								createdAt: now,
								updatedAt: now,
								items: [
									{
										id: 'oi_1',
										orderId: 'ord_restored_1',
										inventoryItemId: 'inv_99',
										listingId: 'lst_99',
										sku: 'BN-0099',
										title: '1947 £5 White Note',
										price: 100.0,
										currency: 'GBP',
										primaryImageHash: 'hash_99'
									}
								]
							}
						]
					})
				}),
				platform: undefined
			} as any);

			expect(ordPostRes.status).toBe(200);
			const ordPostData = await ordPostRes.json();
			expect(ordPostData.upsertedCount).toBe(1);
			expect(ordPostData.itemCount).toBe(1);

			const ordGetRes = await ordersGet({
				request: new Request('http://localhost/api/v1/orders', {
					headers: { Authorization: `Bearer ${token}` }
				}),
				platform: undefined
			} as any);
			expect(ordGetRes.status).toBe(200);
			const ordGetData = await ordGetRes.json();
			expect(ordGetData.orders).toHaveLength(1);
			expect(ordGetData.orders[0].orderNumber).toBe('ORD-2026-0099');
			expect(ordGetData.orders[0].taxAmount).toBe(20.0);
			expect(ordGetData.orders[0].taxLabel).toBe('UK VAT (20%)');
			expect(ordGetData.orders[0].trackingNumber).toBe('RM123456789GB');
			expect(ordGetData.orders[0].items).toHaveLength(1);
			expect(ordGetData.orders[0].items[0].sku).toBe('BN-0099');
			expect(db.select().from(orderItems).all()).toHaveLength(1);
		});

		it('enforces admin-only POST /api/v1/sync/heartbeat and exposes backofficeSync on /api/v1/pulse/health', async () => {
			const db = getDb();
			const adminKey = getConfiguredApiKey();
			const envWithoutPulse: Record<string, unknown> = { OMNIX_API_KEY: adminKey };

			// Ensure/provision a Pulse API key
			const keysRes = await authKeysGet({
				request: new Request('http://localhost/api/v1/auth/keys?ensurePulseKey=true', {
					headers: { Authorization: `Bearer ${adminKey}` }
				}),
				url: new URL('http://localhost/api/v1/auth/keys?ensurePulseKey=true'),
				platform: { env: envWithoutPulse }
			} as any);
			expect(keysRes.status).toBe(200);
			const pulseKey = (await keysRes.json()).pulseApiKey as string;

			const backupIso = new Date(Date.now() - 600_000).toISOString();
			const heartbeatPayload = {
				pollIntervalSeconds: 20,
				daemonActive: true,
				syncStatus: 'ok',
				lastSummary: 'Up to date',
				cmsDirty: false,
				activeListings: 0,
				reservedListings: 0,
				soldListings: 0,
				customersCount: 0,
				ordersCount: 0,
				lastBackupAt: backupIso
			};

			// Pulse key cannot POST heartbeats
			const unauthorizedRes = await syncHeartbeatPost({
				request: new Request('http://localhost/api/v1/sync/heartbeat', {
					method: 'POST',
					headers: {
						'Content-Type': 'application/json',
						Authorization: `Bearer ${pulseKey}`
					},
					body: JSON.stringify(heartbeatPayload)
				}),
				platform: { env: envWithoutPulse }
			} as any);
			expect(unauthorizedRes.status).toBe(401);

			// Storefront admin key posts heartbeat -> 200
			const hbRes = await syncHeartbeatPost({
				request: new Request('http://localhost/api/v1/sync/heartbeat', {
					method: 'POST',
					headers: {
						'Content-Type': 'application/json',
						Authorization: `Bearer ${adminKey}`
					},
					body: JSON.stringify(heartbeatPayload)
				}),
				platform: { env: envWithoutPulse }
			} as any);
			expect(hbRes.status).toBe(200);
			const hbBody = await hbRes.json();
			expect(hbBody.status).toBe('ok');
			expect(typeof hbBody.lastSyncedAt).toBe('string');

			// Pulse health endpoint exposes backofficeSync with in_sync & backup info
			const pulseRes = await pulseHealthGet({
				request: new Request('http://localhost/api/v1/pulse/health', {
					headers: { Authorization: `Bearer ${pulseKey}` }
				}),
				url: new URL('http://localhost/api/v1/pulse/health'),
				platform: { env: envWithoutPulse }
			} as any);
			expect(pulseRes.status).toBe(200);
			const pulseBody = await pulseRes.json();
			expect(pulseBody.metrics.backofficeSync.status).toBe('in_sync');
			expect(pulseBody.metrics.backofficeSync.daemonOnline).toBe(true);
			expect(pulseBody.metrics.backofficeSync.parityOk).toBe(true);
			expect(pulseBody.metrics.backofficeSync.lastBackupAt).toBe(backupIso);

			// Purging storefront clears stored backoffice heartbeat
			const purgeRes = await listingsDelete({
				request: new Request('http://localhost/api/v1/listings?purge=true', {
					method: 'DELETE',
					headers: { Authorization: `Bearer ${adminKey}` }
				}),
				url: new URL('http://localhost/api/v1/listings?purge=true'),
				platform: { env: envWithoutPulse }
			} as any);
			expect(purgeRes.status).toBe(200);

			const afterPurgeRes = await pulseHealthGet({
				request: new Request('http://localhost/api/v1/pulse/health', {
					headers: { Authorization: `Bearer ${pulseKey}` }
				}),
				url: new URL('http://localhost/api/v1/pulse/health'),
				platform: { env: envWithoutPulse }
			} as any);
			const afterPurgeBody = await afterPurgeRes.json();
			expect(afterPurgeBody.metrics.backofficeSync.status).toBe('never_synced');
			expect(db).toBeTruthy();
		});
	});

	describe('Security Remediation, Backup Vault & API Contracts', () => {
		function seedVerifiedCustomer(id = 'cust_sec_1', email = 'collector@example.com') {
			const db = getDb();
			const now = new Date().toISOString();
			db.insert(customers)
				.values({
					id,
					email,
					passwordHash: hashPassword('initialPass123'),
					name: 'Alice Collector',
					emailVerified: true,
					status: 'ACTIVE',
					invoiceApproved: true,
					createdAt: now,
					updatedAt: now
				})
				.run();
			const row = db.select().from(customers).where(eq(customers.id, id)).get()!;
			return toSafeCustomer(row);
		}

		function seedActiveListing(
			id = 'lst_sec_1',
			invId = 'inv_sec_1',
			askingPrice = 45.0,
			sku: string | null = 'UK-001'
		) {
			const db = getDb();
			const now = new Date().toISOString();
			db.insert(listings)
				.values({
					id,
					inventoryItemId: invId,
					slug: id,
					sku,
					status: 'ACTIVE',
					targetChannel: 'showcase',
					askingPrice,
					currency: 'GBP',
					pricingJson: JSON.stringify({ askingPrice, currency: 'GBP' }),
					itemJson: JSON.stringify({ title: '1902 Sovereign', sku }),
					createdAt: now,
					updatedAt: now
				})
				.run();
		}

		it('S-C1: redacts payment secrets, bank details, and SMTP config from public payloads and GET /api/account', async () => {
			const token = getConfiguredApiKey();
			const putRes = await storefrontPut({
				request: new Request('http://localhost/api/v1/storefront', {
					method: 'PUT',
					headers: {
						'Content-Type': 'application/json',
						Authorization: `Bearer ${token}`
					},
					body: JSON.stringify({
						paymentMethods: {
							enableStripe: true,
							enablePaypal: true,
							enableInvoice: true,
							paypalEnvironment: 'sandbox',
							paypalClientId: 'pp_client_pub_123',
							paypalClientSecret: 'pp_secret_PRIVATE',
							stripePublishableKey: 'pk_test_pub_123',
							stripeSecretKey: 'sk_live_PRIVATE',
							invoicePrefix: 'INV-',
							invoiceDueDays: 7,
							bankName: 'Secret Bank',
							bankAccountName: 'Secret Holder',
							bankSortCode: '11-22-33',
							bankAccountNumber: '99887766',
							invoiceFooterNote: 'Pay promptly'
						},
						smtpConfig: {
							host: 'smtp.secret.local',
							port: 465,
							secure: true,
							user: 'mailer@secret.local',
							pass: 'super_secret_smtp_pass',
							fromName: 'Omnix',
							fromEmail: 'shop@example.com'
						}
					})
				}),
				platform: {}
			} as any);
			expect(putRes.status).toBe(200);

			const full = getStorefrontConfigPayload();
			expect(full.paymentMethods?.stripeSecretKey).toBe('sk_live_PRIVATE');
			expect(full.paymentMethods?.paypalClientSecret).toBe('pp_secret_PRIVATE');
			expect(full.smtpConfig?.pass).toBe('super_secret_smtp_pass');

			const pub = getPublicStorefrontConfigPayload() as Record<string, any>;
			expect(pub.smtpConfig).toBeUndefined();
			expect(pub.paymentMethods?.stripeSecretKey).toBeUndefined();
			expect(pub.paymentMethods?.paypalClientSecret).toBeUndefined();
			expect(pub.paymentMethods?.bankName).toBeUndefined();
			expect(pub.paymentMethods?.bankAccountName).toBeUndefined();
			expect(pub.paymentMethods?.bankSortCode).toBeUndefined();
			expect(pub.paymentMethods?.bankAccountNumber).toBeUndefined();
			expect(pub.paymentMethods?.paypalClientId).toBe('pp_client_pub_123');

			const customer = seedVerifiedCustomer();
			const accRes = await accountGet({
				locals: { customer }
			} as any);
			expect(accRes.status).toBe(200);
			const accBody = await accRes.json();
			expect(accBody.paymentMethods.stripeSecretKey).toBeUndefined();
			expect(accBody.paymentMethods.paypalClientSecret).toBeUndefined();
			expect(accBody.paymentMethods.bankSortCode).toBeUndefined();
			expect(accBody.paymentMethods.bankAccountNumber).toBeUndefined();
			expect(accBody.smtpConfig).toBeUndefined();
		});

		it('S-C2: defaults enableStripe to false, blocks STRIPE checkout and ALLOW_UNVERIFIED_PRODUCTION_PAYMENTS in production', async () => {
			expect(DEFAULT_PAYMENT_METHODS.enableStripe).toBe(false);

			const token = getConfiguredApiKey();
			await storefrontPut({
				request: new Request('http://localhost/api/v1/storefront', {
					method: 'PUT',
					headers: {
						'Content-Type': 'application/json',
						Authorization: `Bearer ${token}`
					},
					body: JSON.stringify({
						paymentMethods: {
							...DEFAULT_PAYMENT_METHODS,
							enableStripe: true
						}
					})
				}),
				platform: {}
			} as any);

			const customer = seedVerifiedCustomer('cust_sc2', 'sc2@example.com');
			seedActiveListing('lst_sc2', 'inv_sc2', 30);

			const origNodeEnv = process.env.NODE_ENV;
			const origBypass = process.env.ALLOW_UNVERIFIED_PRODUCTION_PAYMENTS;
			try {
				process.env.NODE_ENV = 'production';
				process.env.ALLOW_UNVERIFIED_PRODUCTION_PAYMENTS = 'true';

				const stripeRes = await checkoutPost({
					request: new Request('http://localhost/api/checkout', {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({
							inventoryItemIds: ['inv_sc2'],
							newAddress: {
								recipientName: 'Alice',
								line1: '1 High St',
								city: 'London',
								postcode: 'SW1A 1AA',
								countryCode: 'GB',
								countryName: 'United Kingdom'
							},
							shippingOptionId: 'uk_1st',
							paymentMethod: 'STRIPE',
							termsAccepted: true
						})
					}),
					locals: { customer }
				} as any);
				expect(stripeRes.status).toBe(400);

				const db = getDb();
				const now = new Date().toISOString();
				db.insert(orders)
					.values({
						id: 'ord_sc2_lock',
						orderNumber: 'ORD-SC2-1',
						customerId: customer.id,
						customerEmail: customer.email,
						customerName: customer.name,
						status: 'CHECKOUT_LOCK',
						paymentMethod: 'PAYPAL',
						subtotalAmount: 30,
						shippingOptionId: 'uk_1st',
						shippingLabel: 'Royal Mail 1st Class',
						shippingAmount: 1.25,
						totalAmount: 31.25,
						currency: 'GBP',
						shippingAddressJson: '{}',
						expiresAt: new Date(Date.now() + 300_000).toISOString(),
						createdAt: now,
						updatedAt: now
					})
					.run();

				const confirmRes = await checkoutConfirmPost({
					request: new Request('http://localhost/api/checkout/confirm', {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({
							orderId: 'ord_sc2_lock',
							paymentReference: 'fake_bypass_attempt'
						})
					}),
					locals: { customer }
				} as any);
				expect(confirmRes.status).toBe(403);
			} finally {
				process.env.NODE_ENV = origNodeEnv;
				if (origBypass === undefined) {
					delete process.env.ALLOW_UNVERIFIED_PRODUCTION_PAYMENTS;
				} else {
					process.env.ALLOW_UNVERIFIED_PRODUCTION_PAYMENTS = origBypass;
				}
			}
		});

		it('S-C3: binds PayPal orders, checks expiry and inventory before capture, and enforces unique paymentReference', async () => {
			const customer = seedVerifiedCustomer('cust_sc3', 'sc3@example.com');
			seedActiveListing('lst_sc3_a', 'inv_sc3_a', 50);
			seedActiveListing('lst_sc3_b', 'inv_sc3_b', 20);

			const db = getDb();
			const now = new Date().toISOString();
			// 1. Expired lock rejected at /paypal/create
			db.insert(orders)
				.values({
					id: 'ord_expired',
					orderNumber: 'ORD-EXP-1',
					customerId: customer.id,
					customerEmail: customer.email,
					customerName: customer.name,
					status: 'CHECKOUT_LOCK',
					paymentMethod: 'PAYPAL',
					subtotalAmount: 50,
					shippingOptionId: 'uk_1st',
					shippingLabel: 'Royal Mail',
					shippingAmount: 1.25,
					totalAmount: 51.25,
					currency: 'GBP',
					shippingAddressJson: '{}',
					expiresAt: new Date(Date.now() - 10_000).toISOString(),
					createdAt: now,
					updatedAt: now
				})
				.run();

			const origEnv = {
				id: process.env.PAYPAL_CLIENT_ID,
				secret: process.env.PAYPAL_CLIENT_SECRET,
				env: process.env.PAYPAL_ENVIRONMENT
			};
			const origFetch = globalThis.fetch;
			let captureCalls = 0;

			try {
				process.env.PAYPAL_CLIENT_ID = 'test_pp_client';
				process.env.PAYPAL_CLIENT_SECRET = 'test_pp_secret';
				process.env.PAYPAL_ENVIRONMENT = 'sandbox';

				const expiredRes = await paypalCreatePost({
					request: new Request('http://localhost/api/checkout/paypal/create', {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({ orderId: 'ord_expired' })
					}),
					locals: { customer }
				} as any);
				expect(expiredRes.status).toBe(409);

				// 2. Active order creates PayPal order and binds paymentReference
				db.insert(orders)
					.values({
						id: 'ord_live',
						orderNumber: 'ORD-LIVE-1',
						customerId: customer.id,
						customerEmail: customer.email,
						customerName: customer.name,
						status: 'CHECKOUT_LOCK',
						paymentMethod: 'PAYPAL',
						subtotalAmount: 50,
						shippingOptionId: 'uk_1st',
						shippingLabel: 'Royal Mail',
						shippingAmount: 1.25,
						totalAmount: 51.25,
						currency: 'GBP',
						shippingAddressJson: '{}',
						expiresAt: new Date(Date.now() + 300_000).toISOString(),
						createdAt: now,
						updatedAt: now
					})
					.run();
				db.insert(orderItems)
					.values({
						id: 'ori_live_1',
						orderId: 'ord_live',
						inventoryItemId: 'inv_sc3_a',
						listingId: 'lst_sc3_a',
						title: '1902 Sovereign',
						price: 50,
						currency: 'GBP'
					})
					.run();

				let nextCapturePayload: any = {
					id: 'PP_ORD_VALID',
					status: 'COMPLETED',
					purchase_units: [
						{
							reference_id: 'ord_live',
							custom_id: 'ORD-LIVE-1',
							payments: {
								captures: [
									{
										id: 'CAP_123',
										status: 'COMPLETED',
										amount: { value: '51.25', currency_code: 'GBP' }
									}
								]
							}
						}
					]
				};

				globalThis.fetch = (async (input: RequestInfo | URL) => {
					const u = String(input);
					if (u.includes('/v1/oauth2/token')) {
						return new Response(
							JSON.stringify({ access_token: 'pp_tok_123', expires_in: 3600 }),
							{ status: 200 }
						);
					}
					if (u.endsWith('/v2/checkout/orders')) {
						return new Response(JSON.stringify({ id: 'PP_ORD_VALID' }), { status: 201 });
					}
					if (u.includes('/capture')) {
						captureCalls++;
						return new Response(JSON.stringify(nextCapturePayload), { status: 201 });
					}
					return new Response('unexpected', { status: 500 });
				}) as typeof fetch;

				const createRes = await paypalCreatePost({
					request: new Request('http://localhost/api/checkout/paypal/create', {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({ orderId: 'ord_live' })
					}),
					locals: { customer }
				} as any);
				expect(createRes.status).toBe(200);
				const createdOrderRow = db.select().from(orders).where(eq(orders.id, 'ord_live')).get()!;
				expect(createdOrderRow.paymentReference).toBe('paypal_pending:PP_ORD_VALID');

				// Mismatched paypalOrderId rejected before capture
				const wrongIdRes = await checkoutConfirmPost({
					request: new Request('http://localhost/api/checkout/confirm', {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({ orderId: 'ord_live', paypalOrderId: 'PP_OTHER' })
					}),
					locals: { customer }
				} as any);
				expect(wrongIdRes.status).toBe(409);
				expect(captureCalls).toBe(0);

				// Amount mismatch rejected
				nextCapturePayload.purchase_units[0].payments.captures[0].amount.value = '1.00';
				const badAmountRes = await checkoutConfirmPost({
					request: new Request('http://localhost/api/checkout/confirm', {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({ orderId: 'ord_live', paypalOrderId: 'PP_ORD_VALID' })
					}),
					locals: { customer }
				} as any);
				expect(badAmountRes.status).toBe(400);
				expect(captureCalls).toBe(1);

				// Reference ID mismatch rejected
				nextCapturePayload.purchase_units[0].payments.captures[0].amount.value = '51.25';
				nextCapturePayload.purchase_units[0].reference_id = 'ord_other';
				const badRefIdRes = await checkoutConfirmPost({
					request: new Request('http://localhost/api/checkout/confirm', {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({ orderId: 'ord_live', paypalOrderId: 'PP_ORD_VALID' })
					}),
					locals: { customer }
				} as any);
				expect(badRefIdRes.status).toBe(400);

				// Already-SOLD listing rejected BEFORE calling capture
				db.update(listings).set({ status: 'SOLD' }).where(eq(listings.id, 'lst_sc3_a')).run();
				const preSoldCount = captureCalls;
				const soldBeforeCaptureRes = await checkoutConfirmPost({
					request: new Request('http://localhost/api/checkout/confirm', {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({ orderId: 'ord_live', paypalOrderId: 'PP_ORD_VALID' })
					}),
					locals: { customer }
				} as any);
				expect(soldBeforeCaptureRes.status).toBe(409);
				expect(captureCalls).toBe(preSoldCount);

				// Restore listing to RESERVED and confirm validly
				db.update(listings).set({ status: 'RESERVED' }).where(eq(listings.id, 'lst_sc3_a')).run();
				nextCapturePayload.purchase_units[0].reference_id = 'ord_live';

				// Concurrent sale during PayPal capture must be caught inside the DB transaction (409)
				const origMockFetch = globalThis.fetch;
				globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
					const resp = await origMockFetch(input, init);
					if (String(input).includes('/capture')) {
						db.update(listings).set({ status: 'SOLD' }).where(eq(listings.id, 'lst_sc3_a')).run();
					}
					return resp;
				}) as typeof fetch;
				const raceConfirmRes = await checkoutConfirmPost({
					request: new Request('http://localhost/api/checkout/confirm', {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({ orderId: 'ord_live', paypalOrderId: 'PP_ORD_VALID' })
					}),
					locals: { customer }
				} as any);
				globalThis.fetch = origMockFetch;
				expect(raceConfirmRes.status).toBe(409);
				expect(db.select().from(orders).where(eq(orders.id, 'ord_live')).get()?.status).toBe('CHECKOUT_LOCK');

				// Restore listing to RESERVED and confirm validly
				db.update(listings).set({ status: 'RESERVED' }).where(eq(listings.id, 'lst_sc3_a')).run();
				const okConfirmRes = await checkoutConfirmPost({
					request: new Request('http://localhost/api/checkout/confirm', {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({ orderId: 'ord_live', paypalOrderId: 'PP_ORD_VALID' })
					}),
					locals: { customer }
				} as any);
				expect(okConfirmRes.status).toBe(200);
				expect(
					db.select().from(orders).where(eq(orders.id, 'ord_live')).get()?.paymentReference
				).toBe('paypal_CAP_123');

				// Reusing same paymentReference on a second order returns 409
				db.insert(orders)
					.values({
						id: 'ord_dup_ref',
						orderNumber: 'ORD-DUP-1',
						customerId: customer.id,
						customerEmail: customer.email,
						customerName: customer.name,
						status: 'CHECKOUT_LOCK',
						paymentMethod: 'STRIPE',
						subtotalAmount: 20,
						shippingOptionId: 'uk_1st',
						shippingLabel: 'Royal Mail',
						shippingAmount: 1.25,
						totalAmount: 21.25,
						currency: 'GBP',
						shippingAddressJson: '{}',
						expiresAt: new Date(Date.now() + 300_000).toISOString(),
						createdAt: now,
						updatedAt: now
					})
					.run();
				db.insert(orderItems)
					.values({
						id: 'ori_dup_1',
						orderId: 'ord_dup_ref',
						inventoryItemId: 'inv_sc3_b',
						listingId: 'lst_sc3_b',
						title: '1902 Half Sovereign',
						price: 20,
						currency: 'GBP'
					})
					.run();

				const dupRefRes = await checkoutConfirmPost({
					request: new Request('http://localhost/api/checkout/confirm', {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({
							orderId: 'ord_dup_ref',
							paymentReference: 'paypal_CAP_123'
						})
					}),
					locals: { customer }
				} as any);
				expect(dupRefRes.status).toBe(409);
			} finally {
				globalThis.fetch = origFetch;
				if (origEnv.id === undefined) delete process.env.PAYPAL_CLIENT_ID;
				else process.env.PAYPAL_CLIENT_ID = origEnv.id;
				if (origEnv.secret === undefined) delete process.env.PAYPAL_CLIENT_SECRET;
				else process.env.PAYPAL_CLIENT_SECRET = origEnv.secret;
				if (origEnv.env === undefined) delete process.env.PAYPAL_ENVIRONMENT;
				else process.env.PAYPAL_ENVIRONMENT = origEnv.env;
			}
		});

		it('Vault, 15MB image guard, and Split-Backup Heartbeat: validates OMNIXBAK, rotates 3 snapshots, sums vaultBytes, rejects 413 images, and persists heartbeat backup fields', async () => {
			const token = getConfiguredApiKey();

			// Unauthenticated vault request -> 401
			const unauthRes = await vaultPut({
				request: new Request('http://localhost/api/v1/backup/vault', {
					method: 'PUT',
					body: Buffer.from('OMNIXBAK_DATA')
				}),
				platform: {}
			} as any);
			expect(unauthRes.status).toBe(401);

			// Invalid magic header -> 400
			const badMagicRes = await vaultPut({
				request: new Request('http://localhost/api/v1/backup/vault', {
					method: 'PUT',
					headers: { Authorization: `Bearer ${token}` },
					body: Buffer.from('NOT_VALID_ARCHIVE')
				}),
				platform: {}
			} as any);
			expect(badMagicRes.status).toBe(400);

			// SHA-256 mismatch -> 400
			const payload1 = Buffer.from('OMNIXBAK\x01snapshot_1');
			const badShaRes = await vaultPut({
				request: new Request('http://localhost/api/v1/backup/vault', {
					method: 'PUT',
					headers: {
						Authorization: `Bearer ${token}`,
						'X-Backup-Sha256': '0'.repeat(64)
					},
					body: payload1
				}),
				platform: {}
			} as any);
			expect(badShaRes.status).toBe(400);

			// Upload 4 valid snapshots -> retains newest 3
			let latestBytes = Buffer.alloc(0);
			let latestSha = '';
			for (let i = 1; i <= 4; i++) {
				const buf = Buffer.from(`OMNIXBAK_V1_ARCHIVE_${i}`);
				const sha = createHash('sha256').update(buf).digest('hex');
				latestBytes = buf;
				latestSha = sha;
				const putOk = await vaultPut({
					request: new Request('http://localhost/api/v1/backup/vault', {
						method: 'PUT',
						headers: {
							Authorization: `Bearer ${token}`,
							'X-Backup-Sha256': sha,
							'X-Backup-Key-Fingerprint': `fp_${i}`
						},
						body: buf
					}),
					platform: {}
				} as any);
				expect(putOk.status).toBe(200);
			}

			const statusRes = await vaultStatusGet({
				request: new Request('http://localhost/api/v1/backup/vault/status', {
					headers: { Authorization: `Bearer ${token}` }
				}),
				platform: {}
			} as any);
			expect(statusRes.status).toBe(200);
			const statusBody = await statusRes.json();
			expect(statusBody.available).toBe(true);
			expect(statusBody.snapshotCount).toBe(3);
			expect(statusBody.sha256).toBe(latestSha);
			expect(statusBody.keyFingerprint).toBe('fp_4');

			const latestRes = await vaultLatestGet({
				request: new Request('http://localhost/api/v1/backup/vault/latest', {
					headers: { Authorization: `Bearer ${token}` }
				}),
				platform: {}
			} as any);
			expect(latestRes.status).toBe(200);
			const downloaded = new Uint8Array(await latestRes.arrayBuffer());
			expect(Buffer.from(downloaded).equals(latestBytes)).toBe(true);

			// Metrics storage includes vaultBytes
			const metrics = getStorefrontHealthMetrics(getDb(), { forceRefreshSlowMetrics: true });
			expect(metrics.integrity.storage.vaultBytes).toBe(VaultStore.getTotalVaultBytes());
			expect(metrics.integrity.storage.totalStorageBytes).toBe(
				metrics.integrity.storage.imageBytes +
					metrics.integrity.storage.databaseBytes +
					metrics.integrity.storage.vaultBytes
			);

			// 15 MB per-image guard returns 413
			const oversizeImage = new Uint8Array(15 * 1024 * 1024 + 1);
			const imgRes = await imagesPost({
				request: new Request('http://localhost/api/v1/images', {
					method: 'POST',
					headers: {
						Authorization: `Bearer ${token}`,
						'Content-Type': 'application/octet-stream'
					},
					body: oversizeImage
				}),
				url: new URL('http://localhost/api/v1/images'),
				platform: {}
			} as any);
			expect(imgRes.status).toBe(413);

			// Split-backup heartbeat telemetry persisted & exposed
			const offPcIso = new Date(Date.now() - 3600 * 1000).toISOString();
			const hbRes = await syncHeartbeatPost({
				request: new Request('http://localhost/api/v1/sync/heartbeat', {
					method: 'POST',
					headers: {
						'Content-Type': 'application/json',
						Authorization: `Bearer ${token}`
					},
					body: JSON.stringify({
						daemonActive: true,
						syncStatus: 'ok',
						lastBackupAt: new Date(Date.now() - 120_000).toISOString(),
						localBackupStatus: 'GREEN',
						offPcBackupStatus: 'WARNING',
						lastOffPcBackupAt: offPcIso,
						backupEncrypted: true
					})
				}),
				platform: {}
			} as any);
			expect(hbRes.status).toBe(200);

			const refreshedMetrics = getStorefrontHealthMetrics(getDb(), { forceRefreshSlowMetrics: true });
			expect(refreshedMetrics.backofficeSync.localBackupStatus).toBe('GREEN');
			expect(refreshedMetrics.backofficeSync.offPcBackupStatus).toBe('WARNING');
			expect(refreshedMetrics.backofficeSync.lastOffPcBackupAt).toBe(offPcIso);
			expect(refreshedMetrics.backofficeSync.lastOffPcBackupAgeSeconds).toBeGreaterThanOrEqual(3500);
			expect(refreshedMetrics.backofficeSync.backupEncrypted).toBe(true);
		});

		it('API Contracts: supports ?mode=queue, top-level sku on listings/batch/[id], newPassword reset, and trackingCarrier', async () => {
			const token = getConfiguredApiKey();
			const authHeaders = {
				'Content-Type': 'application/json',
				Authorization: `Bearer ${token}`
			};

			// 1. ?mode=queue + top-level sku
			const queuedRes = await listingsPost({
				request: new Request('http://localhost/api/v1/listings?mode=queue', {
					method: 'POST',
					headers: authHeaders,
					body: JSON.stringify({
						inventoryItemId: 'inv_queue_1',
						sku: 'Q-SKU-01',
						targetChannel: 'showcase',
						pricing: { askingPrice: 120, currency: 'GBP' },
						item: { title: 'Queued Crown' }
					})
				}),
				url: new URL('http://localhost/api/v1/listings?mode=queue'),
				platform: {}
			} as any);
			expect(queuedRes.status).toBe(201);
			const queuedData = await queuedRes.json();
			expect(queuedData.status).toBe('QUEUED');
			expect(queuedData.sku).toBe('Q-SKU-01');

			// Public item page must return 404 for QUEUED listings
			await expect(
				itemPageLoad({ params: { id: queuedData.storefrontListingId } } as any)
			).rejects.toMatchObject({ status: 404 });

			const listRes = await listingsGet({
				request: new Request('http://localhost/api/v1/listings?status=QUEUED', {
					headers: { Authorization: `Bearer ${token}` }
				}),
				url: new URL('http://localhost/api/v1/listings?status=QUEUED'),
				platform: {}
			} as any);
			const listBody = await listRes.json();
			expect(listBody.listings).toHaveLength(1);
			expect(listBody.listings[0].sku).toBe('Q-SKU-01');

			// PUT /api/v1/listings/[id] updates & returns sku
			const putItemRes = await listingByIdPut({
				request: new Request(`http://localhost/api/v1/listings/${queuedData.storefrontListingId}`, {
					method: 'PUT',
					headers: authHeaders,
					body: JSON.stringify({ sku: 'Q-SKU-02', status: 'ACTIVE' })
				}),
				params: { id: queuedData.storefrontListingId },
				platform: {}
			} as any);
			expect(putItemRes.status).toBe(200);
			const putItemBody = await putItemRes.json();
			expect(putItemBody.sku).toBe('Q-SKU-02');

			const getOneRes = await listingByIdGet({
				request: new Request(`http://localhost/api/v1/listings/${queuedData.storefrontListingId}`, {
					headers: { Authorization: `Bearer ${token}` }
				}),
				params: { id: queuedData.storefrontListingId },
				platform: {}
			} as any);
			expect((await getOneRes.json()).sku).toBe('Q-SKU-02');

			// Batch returns top-level sku
			const batchRes = await batchPost({
				request: new Request('http://localhost/api/v1/listings/batch', {
					method: 'POST',
					headers: authHeaders,
					body: JSON.stringify({
						listings: [
							{
								inventoryItemId: 'inv_batch_sku_1',
								sku: 'BATCH-SKU-99',
								targetChannel: 'showcase',
								pricing: { askingPrice: 15, currency: 'GBP' },
								item: { title: 'Batch Shilling' }
							}
						]
					})
				}),
				platform: {}
			} as any);
			expect(batchRes.status).toBe(200);
			const batchBody = await batchRes.json();
			expect(batchBody.results[0].sku).toBe('BATCH-SKU-99');

			// 2. Customer newPassword reset & session revocation
			const cust = seedVerifiedCustomer('cust_pw_1', 'pwreset@example.com');
			const sess = createCustomerSession(cust.id);
			expect(getCustomerFromSessionToken(sess.token)).not.toBeNull();

			const shortPwRes = await customersPatch({
				request: new Request('http://localhost/api/v1/customers', {
					method: 'PATCH',
					headers: authHeaders,
					body: JSON.stringify({ customerId: cust.id, newPassword: 'short' })
				}),
				platform: {}
			} as any);
			expect(shortPwRes.status).toBe(400);

			const resetPwRes = await customersPatch({
				request: new Request('http://localhost/api/v1/customers', {
					method: 'PATCH',
					headers: authHeaders,
					body: JSON.stringify({ customerId: cust.id, newPassword: 'newStrongPassword99!' })
				}),
				platform: {}
			} as any);
			expect(resetPwRes.status).toBe(200);
			const db = getDb();
			const updatedCust = db.select().from(customers).where(eq(customers.id, cust.id)).get()!;
			expect(verifyPassword('newStrongPassword99!', updatedCust.passwordHash)).toBe(true);
			expect(getCustomerFromSessionToken(sess.token)).toBeNull();

			// 3. Orders PATCH trackingCarrier
			const now = new Date().toISOString();
			db.insert(orders)
				.values({
					id: 'ord_track_1',
					orderNumber: 'ORD-TRK-1',
					customerId: cust.id,
					customerEmail: cust.email,
					customerName: cust.name,
					status: 'PAID',
					paymentMethod: 'INVOICE',
					subtotalAmount: 25,
					shippingOptionId: 'uk_signed',
					shippingLabel: 'Royal Mail Signed For',
					shippingAmount: 2.5,
					totalAmount: 27.5,
					currency: 'GBP',
					shippingAddressJson: '{}',
					createdAt: now,
					updatedAt: now
				})
				.run();

			const patchOrderRes = await ordersPatch({
				request: new Request('http://localhost/api/v1/orders', {
					method: 'PATCH',
					headers: authHeaders,
					body: JSON.stringify({
						orderId: 'ord_track_1',
						status: 'DISPATCHED',
						trackingNumber: 'RM987654321GB',
						trackingCarrier: 'Royal Mail'
					})
				}),
				platform: {}
			} as any);
			expect(patchOrderRes.status).toBe(200);
			const patchedOrder = await patchOrderRes.json();
			expect(patchedOrder.order.trackingCarrier).toBe('Royal Mail');
			expect(patchedOrder.order.trackingNumber).toBe('RM987654321GB');
		});

		it('Phase 2: enforces HKDF enc:v2:, login rate-limit reset, OTP-free email subjects, strict ACTIVE checks, country shipping, ShowcaseAdapter price trust, HTML escaping, 404 missing images, and CSRF Origin check', async () => {
			// 1. enc:v2: HKDF encryption + async scrypt
			const encV2 = encryptPayload('phase2-secret-value')!;
			expect(encV2.startsWith('enc:v2:')).toBe(true);
			expect(decryptPayload(encV2)).toBe('phase2-secret-value');

			const asyncHash = await hashPasswordAsync('asyncPass!1234');
			expect(await verifyPasswordAsync('asyncPass!1234', asyncHash)).toBe(true);
			expect(await verifyPasswordAsync('wrongPass', asyncHash)).toBe(false);

			// 2. OTP omitted from Subject headers & login_email rate limit reset on valid login
			const regRes = await registerPost({
				request: new Request('http://localhost/api/auth/register', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						name: 'Phase Two',
						email: 'phase2@example.com',
						password: 'Phase2Password!'
					})
				}),
				cookies: { set: () => {} },
				getClientAddress: () => '127.0.0.1'
			} as any);
			expect(regRes.status).toBe(201);
			const regOutbox = getDevOutboxForEmail('phase2@example.com');
			expect(regOutbox[0]?.subject).not.toMatch(/\(\d{6}\)/);

			await resendCodePost({
				request: new Request('http://localhost/api/auth/resend-code', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ email: 'phase2@example.com' })
				}),
				getClientAddress: () => '127.0.0.1'
			} as any);
			expect(getDevOutboxForEmail('phase2@example.com')[0]?.subject).not.toMatch(/\(\d{6}\)/);

			await forgotPasswordPost({
				request: new Request('http://localhost/api/auth/forgot-password', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ email: 'phase2@example.com' })
				}),
				getClientAddress: () => '127.0.0.1'
			} as any);
			expect(getDevOutboxForEmail('phase2@example.com')[0]?.subject).not.toMatch(/\(\d{6}\)/);

			const origVitest = process.env.VITEST;
			const origNodeEnv = process.env.NODE_ENV;
			try {
				clearAuthRateLimits();
				delete process.env.VITEST;
				process.env.NODE_ENV = 'production';
				// 4 failed logins should still allow 5th valid login, which resets login_email bucket
				for (let i = 0; i < 4; i++) {
					expect(checkAuthRateLimit('login_email:phase2@example.com', 5, 60_000)).toBe(true);
				}
				const okLogin = await loginPost({
					request: new Request('http://localhost/api/auth/login', {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({
							email: 'phase2@example.com',
							password: 'Phase2Password!'
						})
					}),
					cookies: { set: () => {} },
					getClientAddress: () => '127.0.0.1'
				} as any);
				expect(okLogin.status).toBe(200);
				// Counter reset, so 5 more attempts allowed instead of hitting 429 on 6th check
				for (let i = 0; i < 5; i++) {
					expect(checkAuthRateLimit('login_email:phase2@example.com', 5, 60_000)).toBe(true);
				}
			} finally {
				clearAuthRateLimits();
				if (origVitest === undefined) delete process.env.VITEST;
				else process.env.VITEST = origVitest;
				process.env.NODE_ENV = origNodeEnv;
			}

			// 3. Reject QUEUED & ENDED listings on checkout and inquiry purchase
			const db = getDb();
			const now = new Date().toISOString();
			const cust = seedVerifiedCustomer('cust_p2_1', 'p2buyer@example.com');
			for (const [id, invId, st] of [
				['lst_p2_queued', 'inv_p2_queued', 'QUEUED'],
				['lst_p2_ended', 'inv_p2_ended', 'ENDED']
			] as const) {
				db.insert(listings)
					.values({
						id,
						inventoryItemId: invId,
						slug: id,
						sku: id.toUpperCase(),
						status: st,
						targetChannel: 'showcase',
						askingPrice: 40,
						currency: 'GBP',
						pricingJson: JSON.stringify({ askingPrice: 40, currency: 'GBP' }),
						itemJson: JSON.stringify({ title: `Item ${st}` }),
						createdAt: now,
						updatedAt: now
					})
					.run();
			}

			for (const invId of ['inv_p2_queued', 'inv_p2_ended']) {
				const coRes = await checkoutPost({
					request: new Request('http://localhost/api/checkout', {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({
							inventoryItemIds: [invId],
							newAddress: {
								recipientName: 'Buyer',
								line1: '1 High St',
								city: 'London',
								postcode: 'SW1A 1AA',
								countryCode: 'GB',
								countryName: 'United Kingdom'
							},
							shippingOptionId: 'uk_1st',
							paymentMethod: 'PAYPAL',
							termsAccepted: true
						})
					}),
					locals: { customer: cust }
				} as any);
				expect(coRes.status).toBe(409);

				const inqRes = await inquiriesPost({
					request: new Request('http://localhost/api/inquiries', {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({
							inventoryItemId: invId,
							inquiryType: 'PURCHASE',
							senderName: 'Buyer',
							senderEmail: 'buyer@example.com',
							postalAddress: '1 High St, London',
							paymentMethod: 'BACS',
							termsAccepted: true
						})
					}),
					locals: { customer: cust }
				} as any);
				expect(inqRes.status).toBe(409);
			}

			// 4. Safe lock release keeps listing RESERVED if a second active order holds it
			seedActiveListing('lst_p2_shared', 'inv_p2_shared', 55, 'SH-55');
			db.update(listings).set({ status: 'RESERVED' }).where(eq(listings.id, 'lst_p2_shared')).run();
			for (const ordId of ['ord_hold_a', 'ord_hold_b']) {
				db.insert(orders)
					.values({
						id: ordId,
						orderNumber: `ORD-${ordId}`,
						customerId: cust.id,
						customerEmail: cust.email,
						customerName: cust.name,
						status: 'AWAITING_PAYMENT',
						paymentMethod: 'INVOICE',
						subtotalAmount: 55,
						shippingOptionId: 'uk_1st',
						shippingLabel: 'Royal Mail',
						shippingAmount: 1.25,
						totalAmount: 56.25,
						currency: 'GBP',
						shippingAddressJson: '{}',
						createdAt: now,
						updatedAt: now
					})
					.run();
				db.insert(orderItems)
					.values({
						id: `ori_${ordId}`,
						orderId: ordId,
						inventoryItemId: 'inv_p2_shared',
						listingId: 'lst_p2_shared',
						title: 'Shared Sovereign',
						price: 55,
						currency: 'GBP'
					})
					.run();
			}
			releaseListingIfNoOtherActiveOrder(db, 'inv_p2_shared', 'ord_hold_a', now);
			expect(db.select().from(listings).where(eq(listings.id, 'lst_p2_shared')).get()?.status).toBe('RESERVED');

			// 5. Country-aware shipping options & checkout rejection for invalid zone
			const shipPlugin = new FlatRateShippingPlugin();
			const usOptions = await shipPlugin.getShippingOptions(
				{
					items: [{ inventoryItemId: 'inv_ship', price: 25 }],
					subtotal: 25,
					shippingAddress: { countryCode: 'US', countryName: 'United States', postcode: '10001' },
					currency: 'GBP'
				},
				DEFAULT_SHIPPING_RATES
			);
			expect(usOptions.some((o) => o.id === 'uk_1st')).toBe(false);
			expect(usOptions.some((o) => o.id === 'row')).toBe(true);

			seedActiveListing('lst_p2_us', 'inv_p2_us', 25, 'US-25');
			const badShipRes = await checkoutPost({
				request: new Request('http://localhost/api/checkout', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						inventoryItemIds: ['inv_p2_us'],
						newAddress: {
							recipientName: 'US Buyer',
							line1: '350 5th Ave',
							city: 'New York',
							postcode: '10118',
							countryCode: 'US',
							countryName: 'United States'
						},
						shippingOptionId: 'uk_1st',
						paymentMethod: 'PAYPAL',
						termsAccepted: true
					})
				}),
				locals: { customer: cust }
			} as any);
			expect(badShipRes.status).toBe(400);

			// 5b. Unapproved customer cannot bypass invoiceApproved via POST /api/inquiries PURCHASE hold
			const unapprovedCust = { ...cust, invoiceApproved: false };
			const unapprovedHoldRes = await inquiriesPost({
				request: new Request('http://localhost/api/inquiries', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						inventoryItemId: 'inv_p2_us',
						inquiryType: 'PURCHASE',
						postalAddress: '1 High St, London',
						paymentMethod: 'BACS',
						termsAccepted: true
					})
				}),
				locals: { customer: unapprovedCust }
			} as any);
			expect(unapprovedHoldRes.status).toBe(403);

			// 5c. Inquiry PURCHASE with explicit non-UK countryCode rejects UK shipping zone
			const badInqShipRes = await inquiriesPost({
				request: new Request('http://localhost/api/inquiries', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						inventoryItemId: 'inv_p2_us',
						inquiryType: 'PURCHASE',
						postalAddress: '350 5th Ave, New York, US',
						countryCode: 'US',
						shippingZone: 'uk_1st',
						paymentMethod: 'BACS',
						termsAccepted: true
					})
				}),
				locals: { customer: cust }
			} as any);
			expect(badInqShipRes.status).toBe(400);

			// 6. ShowcaseAdapter ignores client-spoofed bundle item prices
			seedActiveListing('lst_p2_auth', 'inv_p2_auth', 80, 'AUTH-80');
			const inquiryEvent = ShowcaseAdapter.createInquiryEvent({
				inventoryItemId: 'inv_p2_auth',
				senderName: 'Attacker',
				senderEmail: 'atk@example.com',
				message: 'Buy',
				inquiryType: 'PURCHASE',
				bundleItems: [{ inventoryItemId: 'inv_p2_auth', askingPrice: 0.01 }]
			});
			expect(inquiryEvent.inquiryDetails?.agreedPrice).toBe(80);
			expect(inquiryEvent.inquiryDetails?.bundleItems?.[0]?.askingPrice).toBe(80);

			// 7. renderInvoiceEmailHtml escapes HTML injection
			const html = renderInvoiceEmailHtml({
				orderId: 'ord_xss',
				orderNumber: 'ORD-XSS-1',
				invoiceNumber: 'INV-XSS-1',
				status: 'AWAITING_PAYMENT',
				createdAt: '2026-11-17',
				dueDate: '2026-11-24',
				customerName: '<script>alert(1)</script>',
				customerEmail: 'xss@example.com',
				shippingAddress: {
					recipientName: '<img src=x onerror=alert(2)>',
					line1: '<b>Line1</b>'
				},
				items: [{ sku: 'SKU<1>', title: '<svg onload=alert(3)>', price: 10, currency: 'GBP' }],
				subtotalAmount: 10,
				shippingLabel: 'Royal Mail',
				shippingAmount: 1.25,
				taxAmount: 0,
				taxLabel: 'Exempt',
				totalAmount: 11.25,
				currency: 'GBP',
				paymentMethod: 'INVOICE',
				bankDetails: {
					bankName: 'Bank',
					accountName: 'Owner',
					sortCode: '00-00-00',
					accountNumber: '12345678'
				},
				footerNote: 'Note',
				storeName: 'Omnix <Shop>',
				storeEmail: 'shop@example.com',
				storeAddress: 'London',
				invoiceUrl: 'javascript:alert(4)'
			});
			expect(html).not.toContain('<script>alert(1)</script>');
			expect(html).not.toContain('<img src=x onerror=alert(2)>');
			expect(html).not.toContain('<svg onload=alert(3)>');
			expect(html).not.toContain('href="javascript:alert(4)"');
			expect(html).toContain('&lt;img src=x onerror=alert(2)&gt;');
			expect(html).toContain('&lt;svg onload=alert(3)&gt;');
			const fallbackNameHtml = renderInvoiceEmailHtml({
				orderId: 'ord-xss-2',
				orderNumber: 'ORD-XSS-2',
				invoiceNumber: 'INV-XSS-2',
				status: 'AWAITING_PAYMENT',
				createdAt: '2026-11-17',
				dueDate: '2026-11-24',
				customerName: '<script>alert(1)</script>',
				customerEmail: 'xss@example.com',
				shippingAddress: { line1: 'Line1' },
				items: [],
				subtotalAmount: 10,
				shippingLabel: 'Royal Mail',
				shippingAmount: 1.25,
				taxAmount: 0,
				taxLabel: 'Exempt',
				totalAmount: 11.25,
				currency: 'GBP',
				paymentMethod: 'INVOICE',
				bankDetails: { bankName: 'Bank', accountName: 'Owner', sortCode: '00-00-00', accountNumber: '12345678' },
				footerNote: 'Note',
				storeName: 'Omnix',
				storeEmail: 'shop@example.com',
				storeAddress: 'London',
				invoiceUrl: 'https://shop.example.com/inv/2'
			});
			expect(fallbackNameHtml).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');

			// 8. Missing 64-hex image hash returns null & 404 with Cache-Control: no-store
			const missingHash = 'f'.repeat(64);
			expect(ImageStore.getImage(missingHash)).toBeNull();
			const missingImgRes = await imageHashGet({ params: { hash: missingHash } } as any);
			expect(missingImgRes.status).toBe(404);
			expect(missingImgRes.headers.get('Cache-Control')).toBe('no-store');

			// 9. CSRF Origin guard rejects cross-origin POST outside /api/v1/
			const csrfRes = await serverHandle({
				event: {
					request: new Request('https://shop.example.com/api/checkout', {
						method: 'POST',
						headers: { Origin: 'https://evil.attacker' }
					}),
					url: new URL('https://shop.example.com/api/checkout'),
					cookies: { get: () => undefined },
					locals: {}
				} as any,
				resolve: async () => new Response('ok', { status: 200 })
			});
			expect(csrfRes.status).toBe(403);
		});

		it('does not leak raw upstream PayPal error text to clients on create or capture failure', async () => {
			const db = getDb();
			const customer = seedVerifiedCustomer();
			const now = new Date().toISOString();
			const futureIso = new Date(Date.now() + 15 * 60 * 1000).toISOString();

			db.insert(orders)
				.values({
					id: 'ord_pp_err',
					orderNumber: 'ORD-PP-ERR-1',
					customerId: customer.id,
					customerEmail: customer.email,
					customerName: customer.name,
					status: 'CHECKOUT_LOCK',
					paymentMethod: 'PAYPAL',
					paymentReference: 'paypal_pending:PP_ERR_ORDER_1',
					subtotalAmount: 25,
					shippingOptionId: 'uk_1st',
					shippingLabel: 'Royal Mail',
					shippingAmount: 1.25,
					totalAmount: 26.25,
					currency: 'GBP',
					shippingAddressJson: '{}',
					expiresAt: futureIso,
					createdAt: now,
					updatedAt: now
				})
				.run();

			const origEnv = {
				id: process.env.PAYPAL_CLIENT_ID,
				secret: process.env.PAYPAL_CLIENT_SECRET,
				env: process.env.PAYPAL_ENVIRONMENT
			};
			const origFetch = globalThis.fetch;

			try {
				process.env.PAYPAL_CLIENT_ID = 'test_pp_client';
				process.env.PAYPAL_CLIENT_SECRET = 'test_pp_secret';
				process.env.PAYPAL_ENVIRONMENT = 'sandbox';
				globalThis.fetch = (async () =>
					new Response(
						JSON.stringify({
							name: 'INTERNAL_SERVER_ERROR',
							debug_id: 'SECRET_DEBUG_ID_999',
							message: 'Upstream internal token error'
						}),
						{ status: 500 }
					)) as any;

				const createErrRes = await paypalCreatePost({
					request: new Request('http://localhost/api/checkout/paypal/create', {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({ orderId: 'ord_pp_err' })
					}),
					locals: { customer }
				} as any);
				expect(createErrRes.status).toBe(502);
				const createErrBody = await createErrRes.json();
				expect(createErrBody.message).not.toContain('SECRET_DEBUG_ID_999');
				expect(createErrBody.message).not.toContain('INTERNAL_SERVER_ERROR');

				const confirmErrRes = await checkoutConfirmPost({
					request: new Request('http://localhost/api/checkout/confirm', {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({
							orderId: 'ord_pp_err',
							paypalOrderId: 'PP_ERR_ORDER_1'
						})
					}),
					locals: { customer }
				} as any);
				expect(confirmErrRes.status).toBe(502);
				const confirmErrBody = await confirmErrRes.json();
				expect(confirmErrBody.message).not.toContain('SECRET_DEBUG_ID_999');
				expect(confirmErrBody.message).not.toContain('INTERNAL_SERVER_ERROR');
			} finally {
				globalThis.fetch = origFetch;
				if (origEnv.id === undefined) delete process.env.PAYPAL_CLIENT_ID;
				else process.env.PAYPAL_CLIENT_ID = origEnv.id;
				if (origEnv.secret === undefined) delete process.env.PAYPAL_CLIENT_SECRET;
				else process.env.PAYPAL_CLIENT_SECRET = origEnv.secret;
				if (origEnv.env === undefined) delete process.env.PAYPAL_ENVIRONMENT;
				else process.env.PAYPAL_ENVIRONMENT = origEnv.env;
			}
		});
	});
});
