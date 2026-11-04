import { describe, it, expect, beforeEach } from 'vitest';
import { getDb, resetDbForTesting, getStorefrontConfigPayload } from '$lib/server/db';
import { listings } from '$lib/server/db/schema';
import { ImageStore } from '$lib/server/storage/ImageStore';
import { verifyBearerToken, verifyEbayWebhookSignature, computeEbayWebhookHmac, getConfiguredApiKey } from '$lib/server/auth/apiAuth';
import { AdapterRegistry } from '$lib/server/adapters/AdapterRegistry';
import { EbayAdapter } from '$lib/server/adapters/EbayAdapter';
import { ColnectAdapter } from '$lib/server/adapters/ColnectAdapter';
import { ShowcaseAdapter } from '$lib/server/adapters/ShowcaseAdapter';
import type { ListingPayload } from '$lib/server/adapters/StoreAdapter';
import { slugify } from '$lib/utils/slug';
import { compareNumismaticSections, getSectionGroupKey, groupSectionsByType } from '$lib/utils/numismatic';
import { computePriceFacets, PRESET_PRICE_TIERS, type PriceBandConfig } from '$lib/utils/priceBands';
import { PUT as storefrontPut } from '../src/routes/api/v1/storefront/+server';
import { POST as batchPost } from '../src/routes/api/v1/listings/batch/+server';

describe('Omnix Storefront Core Specifications', () => {
	beforeEach(() => {
		resetDbForTesting();
		ImageStore.clearMemoryForTesting();
	});

	describe('Database & Storefront Configuration', () => {
		it('initializes with default numismatic store configuration', () => {
			const config = getStorefrontConfigPayload();
			expect(config.branding.storeName).toBe('Coins on a Budget');
			expect(config.branding.themePreset).toBe('OMNIX_CLASSIC');
			expect(config.branding.accentColorHex).toBe('#1976D2');
			expect(config.contactPage.enableGeneralInquiryForm).toBe(true);
			expect(config.termsPage.requireTermsAcknowledgementOnInquiry).toBe(true);
			expect(config.aboutPage.headline).toContain('Coins on a Budget');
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

		it('verifies valid HMAC signatures for eBay webhooks', () => {
			const payload = JSON.stringify({
				topic: 'ITEM.SOLD',
				data: { inventoryItemId: 'inv_123', soldPrice: 100 }
			});
			const sig = computeEbayWebhookHmac(payload);
			expect(verifyEbayWebhookSignature(payload, sig)).toBe(true);
			expect(verifyEbayWebhookSignature(payload, 'invalid-signature')).toBe(false);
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
		it('registers all 3 adapters: eBay, Colnect, Showcase', async () => {
			const caps = await AdapterRegistry.getAllCapabilities();
			const adapterIds = caps.map((c) => c.adapterId);
			expect(adapterIds).toContain('ebay');
			expect(adapterIds).toContain('colnect');
			expect(adapterIds).toContain('showcase');
		});

		it('declares capability features and specifics constraints accurately', async () => {
			const ebay = AdapterRegistry.getAdapter('ebay');
			const colnect = AdapterRegistry.getAdapter('colnect');
			const showcase = AdapterRegistry.getAdapter('showcase');

			const ebayCaps = await ebay!.provides();
			expect(ebayCaps.features).toContain('AUTO_DELIST_ON_SOLD');
			expect(ebayCaps.features).toContain('OFFERS_ENABLED');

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

		it('publishes listing through EbayAdapter and maps item specifics', async () => {
			const ebay = new EbayAdapter();
			const result = await ebay.publishListing(sampleCoinPayload);
			expect(result.channel).toBe('ebay');
			expect(result.externalListingId).toMatch(/^\d{12}$/);
			expect(result.externalUrl).toContain('https://www.ebay.co.uk/itm/');

			const offer = ebay.mapToEbayInventoryOffer(sampleCoinPayload);
			expect(offer.categoryId).toBe('3394'); // British Coins
			expect(offer.aspects['Certification']).toEqual(['PCGS']);
			expect(offer.bestOfferTerms?.bestOfferEnabled).toBe(true);
		});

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
		it('processes eBay webhook ITEM.SOLD and queues event for client pull', () => {
			const webhookBody = {
				topic: 'ITEM.SOLD',
				data: {
					inventoryItemId: 'inv_8f92a1c0-4b3d-4e1a-9c2b-112233445566',
					externalListingId: '123456789012',
					amount: 470.0,
					currency: 'GBP',
					buyerUsername: 'numis_collector_uk',
					orderId: '22-98765-43210'
				}
			};

			const events = EbayAdapter.processWebhookPayload(webhookBody);
			expect(events.length).toBe(1);
			expect(events[0].type).toBe('ITEM_SOLD');
			expect(events[0].inventoryItemId).toBe('inv_8f92a1c0-4b3d-4e1a-9c2b-112233445566');
			expect(events[0].saleDetails?.soldPrice).toBe(470.0);
			expect(events[0].saleDetails?.buyerHandle).toBe('numis_collector_uk');
		});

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
	});
});
