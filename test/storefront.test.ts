import { describe, it, expect, beforeEach } from 'vitest';
import { getDb, resetDbForTesting, getStorefrontConfigPayload } from '$lib/server/db';
import {
	customerAddresses,
	customers,
	listings,
	orderItems,
	orders,
	syncEvents
} from '$lib/server/db/schema';
import { ImageStore } from '$lib/server/storage/ImageStore';
import { verifyBearerToken, verifyPulseBearerToken, getConfiguredApiKey, getConfiguredPulseApiKey } from '$lib/server/auth/apiAuth';
import { AdapterRegistry } from '$lib/server/adapters/AdapterRegistry';
import { ColnectAdapter } from '$lib/server/adapters/ColnectAdapter';
import { ShowcaseAdapter } from '$lib/server/adapters/ShowcaseAdapter';
import type { ListingPayload } from '$lib/server/adapters/StoreAdapter';
import { slugify } from '$lib/utils/slug';
import { compareNumismaticSections, getSectionGroupKey, groupSectionsByType } from '$lib/utils/numismatic';
import { computePriceFacets, PRESET_PRICE_TIERS, type PriceBandConfig } from '$lib/utils/priceBands';
import { PUT as storefrontPut } from '../src/routes/api/v1/storefront/+server';
import { GET as authKeysGet, POST as authKeysPost } from '../src/routes/api/v1/auth/keys/+server';
import { GET as healthGet } from '../src/routes/api/v1/health/+server';
import { GET as pulseHealthGet } from '../src/routes/api/v1/pulse/health/+server';
import { POST as batchPost } from '../src/routes/api/v1/listings/batch/+server';
import { DELETE as listingsDelete } from '../src/routes/api/v1/listings/+server';
import { DELETE as ordersDelete, GET as ordersGet, POST as ordersPost } from '../src/routes/api/v1/orders/+server';
import { DELETE as customersDelete, GET as customersGet, POST as customersPost } from '../src/routes/api/v1/customers/+server';
import { POST as inquiriesPost } from '../src/routes/api/inquiries/+server';
import { POST as syncHeartbeatPost } from '../src/routes/api/v1/sync/heartbeat/+server';
import { GET as syncUpdatesGet } from '../src/routes/api/v1/sync/updates/+server';

describe('Omnix Storefront Core Specifications', () => {
	beforeEach(() => {
		resetDbForTesting();
		ImageStore.clearMemoryForTesting();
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
			const sampleBytes = new TextEncoder().encode('Test coin obverse image content bytes');
			const stored = ImageStore.storeImage(sampleBytes, 'image/jpeg');

			expect(stored.sha256Hash).toMatch(/^[0-9a-f]{64}$/);
			expect(stored.sizeBytes).toBe(sampleBytes.byteLength);

			const missing = ImageStore.checkMissingHashes([stored.sha256Hash, '0000000000000000000000000000000000000000000000000000000000000000']);
			expect(missing).toEqual(['0000000000000000000000000000000000000000000000000000000000000000']);

			const retrieved = ImageStore.getImage(stored.sha256Hash);
			expect(retrieved).not.toBeNull();
			expect(new TextDecoder().decode(retrieved!.data)).toBe('Test coin obverse image content bytes');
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

		it('returns passwordHash on GET /api/v1/customers and restores customers + addresses + orders via POST', async () => {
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
			const custGetData = await custGetRes.json();
			expect(custGetData.customers).toHaveLength(2);

			const alice = custGetData.customers.find((c: any) => c.id === 'cust_restored_1');
			expect(alice.email).toBe('collector@example.com');
			expect(alice.passwordHash).toBe('scrypt:abc123salt:deadbeefhash');
			expect(alice.abandonedLockCount).toBe(2);
			expect(alice.invoiceApproved).toBe(true);
			expect(alice.addresses).toHaveLength(1);
			expect(alice.addresses[0].postcode).toBe('EC2R 8AH');

			const legacy = custGetData.customers.find((c: any) => c.id === 'cust_restored_2');
			expect(legacy.passwordHash).toMatch(/^!disabled:/);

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
});
