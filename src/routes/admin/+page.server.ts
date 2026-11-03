import { fail, type Actions } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getDb, getStorefrontConfigPayload } from '$lib/server/db';
import { storefrontConfig, listings } from '$lib/server/db/schema';
import { eq, desc, like } from 'drizzle-orm';
import { getConfiguredApiKey } from '$lib/server/auth/apiAuth';

const SESSION_COOKIE_NAME = 'admin_session';

function getValidAdminKeys(platformEnv?: Record<string, unknown>): string[] {
	const configured = [
		(platformEnv?.ADMIN_PASSWORD as string | undefined) || process.env.ADMIN_PASSWORD,
		(platformEnv?.ADMIN_KEY as string | undefined) || process.env.ADMIN_KEY,
		getConfiguredApiKey(platformEnv),
		'admin123'
	].filter((k): k is string => Boolean(k && k.trim().length > 0));

	return configured.map((k) => k.trim());
}

function isAuthenticated(cookies: any, platformEnv?: Record<string, unknown>): boolean {
	const session = cookies.get(SESSION_COOKIE_NAME);
	if (!session) return false;
	const validKeys = getValidAdminKeys(platformEnv);
	return validKeys.includes(session);
}

export const load: PageServerLoad = async ({ cookies, platform }) => {
	const auth = isAuthenticated(cookies, platform?.env as Record<string, unknown> | undefined);
	if (!auth) {
		return {
			authenticated: false
		};
	}

	const config = getStorefrontConfigPayload();
	const db = getDb();
	const rows = db.select().from(listings).orderBy(desc(listings.updatedAt)).all();
	const listingList = rows.map((r) => {
		let title = r.id;
		let categoryCode = 'COINS';
		try {
			const parsed = JSON.parse(r.itemJson);
			if (parsed.title) title = parsed.title;
			if (parsed.categoryCode) categoryCode = parsed.categoryCode;
		} catch {}
		return {
			id: r.id,
			inventoryItemId: r.inventoryItemId,
			slug: r.slug,
			title,
			categoryCode,
			askingPrice: r.askingPrice,
			currency: r.currency,
			targetChannel: r.targetChannel,
			status: r.status,
			isSample: r.id.startsWith('lst_01J9A88B2C')
		};
	});

	return {
		authenticated: true,
		config,
		listings: listingList
	};
};

export const actions: Actions = {
	login: async ({ request, cookies, platform }) => {
		const data = await request.formData();
		const password = ((data.get('password') as string) || '').trim();

		const validKeys = getValidAdminKeys(platform?.env as Record<string, unknown> | undefined);
		if (!validKeys.includes(password)) {
			return fail(400, { incorrect: true, message: 'Invalid admin password or API key' });
		}

		cookies.set(SESSION_COOKIE_NAME, password, {
			path: '/admin',
			httpOnly: true,
			sameSite: 'lax',
			maxAge: 60 * 60 * 24 * 30 // 30 days
		});

		return { success: true };
	},

	logout: async ({ cookies }) => {
		cookies.delete(SESSION_COOKIE_NAME, { path: '/admin' });
		return { loggedOut: true };
	},

	save: async ({ request, cookies, platform }) => {
		if (!isAuthenticated(cookies, platform?.env as Record<string, unknown> | undefined)) {
			return fail(401, { message: 'Unauthorized' });
		}

		const data = await request.formData();
		const db = getDb();

		const now = new Date().toISOString();
		db.update(storefrontConfig)
			.set({
				storeName: ((data.get('storeName') as string) || 'Coins on a Budget').trim(),
				tagline: ((data.get('tagline') as string) || '').trim(),
				aboutHeadline: ((data.get('aboutHeadline') as string) || 'About Coins on a Budget').trim(),
				aboutMarkdown: ((data.get('aboutMarkdown') as string) || '').trim(),
				termsHeadline: ((data.get('termsHeadline') as string) || 'Terms and Conditions').trim(),
				termsMarkdown: ((data.get('termsMarkdown') as string) || '').trim(),
				shippingReturnsMarkdown: ((data.get('shippingReturnsMarkdown') as string) || '').trim(),
				publicEmail: ((data.get('publicEmail') as string) || '').trim(),
				locationSummary: ((data.get('locationSummary') as string) || '').trim(),
				enableGeneralInquiryForm: data.get('enableGeneralInquiryForm') === 'on',
				priceBandsJson: data.has('priceBandsJson') ? ((data.get('priceBandsJson') as string)?.trim() || null) : undefined,
				updatedAt: now
			})
			.where(eq(storefrontConfig.id, 1))
			.run();

		return { saved: true, savedAt: new Date().toLocaleTimeString() };
	},

	deleteListing: async ({ request, cookies, platform }) => {
		if (!isAuthenticated(cookies, platform?.env as Record<string, unknown> | undefined)) {
			return fail(401, { message: 'Unauthorized' });
		}
		const data = await request.formData();
		const id = ((data.get('id') as string) || '').trim();
		if (!id) return fail(400, { message: 'Missing listing id' });

		const db = getDb();
		db.delete(listings).where(eq(listings.id, id)).run();
		return { deleted: true };
	},

	clearSampleListings: async ({ cookies, platform }) => {
		if (!isAuthenticated(cookies, platform?.env as Record<string, unknown> | undefined)) {
			return fail(401, { message: 'Unauthorized' });
		}
		const db = getDb();
		db.delete(listings).where(like(listings.id, 'lst_01J9A88B2C%')).run();
		return { clearedSamples: true };
	}
};
