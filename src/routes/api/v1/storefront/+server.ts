// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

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
import {
	normalizeAnnouncementStyle,
	sanitizeAnnouncementExpiresAt,
	sanitizeAnnouncementLinkUrl
} from '$lib/utils/announcement';

function redactStorefrontConfigForApi(payload: StorefrontConfigPayload) {
	const { paypalClientSecret, stripeSecretKey, ...safePaymentMethods } =
		payload.paymentMethods || {};
	const smtpConfig = payload.smtpConfig
		? (() => {
				const { pass, ...safeSmtp } = payload.smtpConfig;
				return {
					...safeSmtp,
					hasPassword: Boolean(pass)
				};
			})()
		: undefined;

	return {
		...payload,
		paymentMethods: {
			...safePaymentMethods,
			hasPaypalClientSecret: Boolean(paypalClientSecret),
			hasStripeSecretKey: Boolean(stripeSecretKey)
		},
		...(smtpConfig !== undefined ? { smtpConfig } : {}),
		coBranding: {
			poweredBy: 'Omnix Storefront'
		}
	};
}

export const GET: RequestHandler = async ({ request, platform }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	const payload = getStorefrontConfigPayload();
	return json(redactStorefrontConfigForApi(payload), {
		headers: { 'Cache-Control': 'no-store' }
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
		? (body.paymentMethods
			? (() => {
				const {
					hasPaypalClientSecret: _hp,
					hasStripeSecretKey: _hs,
					paypalClientSecret,
					stripeSecretKey,
					...incomingPaymentMethods
				} = body.paymentMethods as unknown as Record<string, unknown>;
				return JSON.stringify({
					...current.paymentMethods,
					...incomingPaymentMethods,
					paypalClientSecret:
						(typeof paypalClientSecret === 'string' && paypalClientSecret.trim()) ||
						current.paymentMethods?.paypalClientSecret,
					stripeSecretKey:
						(typeof stripeSecretKey === 'string' && stripeSecretKey.trim()) ||
						current.paymentMethods?.stripeSecretKey
				});
			})()
			: null)
		: undefined;
	const nextSmtpConfigJson = body.smtpConfig !== undefined
		? (body.smtpConfig
			? (() => {
				const {
					hasPassword: _hpw,
					pass,
					...incomingSmtp
				} = body.smtpConfig as unknown as Record<string, unknown>;
				return JSON.stringify({
					...current.smtpConfig,
					...incomingSmtp,
					pass: (typeof pass === 'string' && pass.trim()) || current.smtpConfig?.pass
				});
			})()
			: null)
		: undefined;
	const nextEmailTemplatesJson = body.emailTemplates !== undefined
		? (body.emailTemplates ? JSON.stringify({
				...current.emailTemplates,
				...body.emailTemplates
		  }) : null)
		: undefined;
	const nextAnnouncementJson = body.announcement !== undefined
		? (body.announcement && typeof body.announcement === 'object' && !Array.isArray(body.announcement)
			? JSON.stringify({
				enabled: Boolean(body.announcement.enabled),
				message: typeof body.announcement.message === 'string' ? body.announcement.message.trim().slice(0, 180) : '',
				style: normalizeAnnouncementStyle(body.announcement.style),
				linkLabel: typeof body.announcement.linkLabel === 'string' && body.announcement.linkLabel.trim()
					? body.announcement.linkLabel.trim().slice(0, 40)
					: null,
				linkUrl: sanitizeAnnouncementLinkUrl(body.announcement.linkUrl),
				expiresAt: sanitizeAnnouncementExpiresAt(body.announcement.expiresAt)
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

	return json(redactStorefrontConfigForApi(getStorefrontConfigPayload(db)), {
		headers: { 'Cache-Control': 'no-store' }
	});
};
