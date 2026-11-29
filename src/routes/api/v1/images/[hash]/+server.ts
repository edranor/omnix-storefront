// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { type RequestHandler } from '@sveltejs/kit';
import { ImageStore } from '$lib/server/storage/ImageStore';

export const GET: RequestHandler = async ({ params }) => {
	const hash = params.hash || '';
	const img = ImageStore.getImage(hash);

	if (!img) {
		return new Response('Image not found', {
			status: 404,
			headers: {
				'Cache-Control': 'no-store'
			}
		});
	}

	return new Response(img.data as unknown as BodyInit, {
		status: 200,
		headers: {
			'Content-Type': img.mimeType,
			'Cache-Control': 'public, max-age=31536000, immutable',
			'X-Content-Type-Options': 'nosniff',
			'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'"
		}
	});
};
