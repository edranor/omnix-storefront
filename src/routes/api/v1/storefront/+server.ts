import { json, type RequestHandler } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { verifyBearerToken } from '$lib/server/auth/apiAuth';
import {
	ensureDefaultStorefrontConfig,
	getDb,
	getStorefrontConfigPayload,
	type StorefrontConfigPayload
} from '$lib/server/db';
import { storefrontConfig } from '$lib/server/db/schema';
import { pluginRegistry } from '$lib/server/plugins/PluginRegistry';
import { encryptPayload } from '$lib/server/security/encryption';

export const GET: RequestHandler = async ({ request, platform }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	const payload = getStorefrontConfigPayload();
	return json({
		...payload,
		coBranding: {
			poweredBy: 'Omnix Storefront'
		}
	});
};

export const PUT: RequestHandler = async ({ request, platform }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	let body: Partial<StorefrontConfigPayload>;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Bad Request', message: 'Invalid JSON body' }, { status: 400 });
	}

	const db = getDb();
	ensureDefaultStorefrontConfig(db);
	const current = getStorefrontConfigPayload(db);

	const nextBranding = {
		...current.branding,
		...(body.branding || {})
	};
	const nextContact = {
		...current.contactPage,
		...(body.contactPage || {})
	};
	const nextTerms = {
		...current.termsPage,
		...(body.termsPage || {})
	};
	const nextAbout = {
		...current.aboutPage,
		...(body.aboutPage || {})
	};
	const nextPriceBandsJson = body.priceBands !== undefined
		? (body.priceBands ? JSON.stringify(body.priceBands) : null)
		: undefined;
	let nextShippingRatesJson: string | null | undefined = undefined;
	if (body.shippingRates !== undefined) {
		if (body.shippingRates) {
			const updatedRates = pluginRegistry.setFlatRateShippingConfig(db, body.shippingRates);
			nextShippingRatesJson = JSON.stringify(updatedRates);
		} else {
			nextShippingRatesJson = null;
		}
	}
	const nextPaymentMethodsJson = body.paymentMethods !== undefined
		? (body.paymentMethods ? JSON.stringify({
				...current.paymentMethods,
				...body.paymentMethods
		  }) : null)
		: undefined;
	const nextSmtpConfigJson = body.smtpConfig !== undefined
		? (body.smtpConfig ? JSON.stringify({
				...current.smtpConfig,
				...body.smtpConfig
		  }) : null)
		: undefined;
	const nextEmailTemplatesJson = body.emailTemplates !== undefined
		? (body.emailTemplates ? JSON.stringify({
				...current.emailTemplates,
				...body.emailTemplates
		  }) : null)
		: undefined;
	const sanitizeAnnouncementLinkUrl = (raw: unknown): string | null => {
		if (typeof raw !== 'string') return null;
		const trimmed = raw.trim();
		if (!trimmed) return null;
		if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
		if (/^https?:\/\//i.test(trimmed)) return trimmed;
		return null;
	};
	const nextAnnouncementJson = body.announcement !== undefined
		? (body.announcement
			? JSON.stringify({
				enabled: Boolean(body.announcement.enabled),
				message: typeof body.announcement.message === 'string' ? body.announcement.message.trim().slice(0, 180) : '',
				style: ['INFO', 'PROMO', 'NOTICE'].includes(String(body.announcement.style || '').toUpperCase())
					? String(body.announcement.style).toUpperCase()
					: 'INFO',
				linkLabel: typeof body.announcement.linkLabel === 'string' && body.announcement.linkLabel.trim()
					? body.announcement.linkLabel.trim().slice(0, 40)
					: null,
				linkUrl: sanitizeAnnouncementLinkUrl(body.announcement.linkUrl),
				expiresAt: typeof body.announcement.expiresAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.announcement.expiresAt.trim())
					? body.announcement.expiresAt.trim()
					: null
			})
			: null)
		: undefined;

	const now = new Date().toISOString();
	const updateValues: Record<string, any> = {
		storeName: nextBranding.storeName,
		tagline: nextBranding.tagline,
		publicUrl: nextBranding.publicUrl !== undefined ? (nextBranding.publicUrl?.trim() || null) : current.branding.publicUrl ?? null,
		logoImageHash: nextBranding.logoImageHash ?? null,
		heroBannerImageHash: nextBranding.heroBannerImageHash ?? null,
		themePreset: nextBranding.themePreset,
		accentColorHex: nextBranding.accentColorHex,
		contactHeadline: nextContact.headline,
		contactMarkdown: nextContact.bodyMarkdown,
		publicEmail: nextContact.publicEmail,
		locationSummary: nextContact.locationSummary,
		enableGeneralInquiryForm: Boolean(nextContact.enableGeneralInquiryForm),
		termsHeadline: nextTerms.headline,
		termsMarkdown: nextTerms.termsMarkdown,
		shippingReturnsMarkdown: nextTerms.shippingAndReturnsMarkdown,
		requireTermsAck: Boolean(nextTerms.requireTermsAcknowledgementOnInquiry),
		aboutHeadline: nextAbout.headline,
		aboutMarkdown: nextAbout.bodyMarkdown,
		updatedAt: now
	};
	if (nextPriceBandsJson !== undefined) {
		updateValues.priceBandsJson = nextPriceBandsJson;
	}
	if (nextShippingRatesJson !== undefined) {
		updateValues.shippingRatesJson = nextShippingRatesJson;
	}
	if (nextPaymentMethodsJson !== undefined) {
		updateValues.paymentMethodsJson = encryptPayload(nextPaymentMethodsJson);
	}
	if (nextSmtpConfigJson !== undefined) {
		updateValues.smtpConfigJson = encryptPayload(nextSmtpConfigJson);
	}
	if (nextEmailTemplatesJson !== undefined) {
		updateValues.emailTemplatesJson = nextEmailTemplatesJson;
	}
	if (nextAnnouncementJson !== undefined) {
		updateValues.announcementJson = nextAnnouncementJson;
	}

	db.update(storefrontConfig)
		.set(updateValues)
		.where(eq(storefrontConfig.id, 1))
		.run();

	return json({
		...getStorefrontConfigPayload(db),
		coBranding: {
			poweredBy: 'Omnix Storefront'
		}
	});
};
