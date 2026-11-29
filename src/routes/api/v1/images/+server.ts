// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { json, type RequestHandler } from '@sveltejs/kit';
import { verifyBearerToken } from '$lib/server/auth/apiAuth';
import { ImageStore } from '$lib/server/storage/ImageStore';

const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

function payloadTooLargeResponse() {
	return json(
		{ error: 'Payload Too Large', message: 'Image exceeds maximum allowed size of 15 MB' },
		{ status: 413 }
	);
}

export const POST: RequestHandler = async ({ request, platform, url }) => {
	const auth = verifyBearerToken(request, platform?.env as Record<string, unknown> | undefined);
	if (!auth.valid) return auth.errorResponse!;

	const contentType = request.headers.get('content-type') || 'application/octet-stream';
	const expectedHash =
		request.headers.get('x-image-sha256') || url.searchParams.get('hash') || undefined;

	const contentLengthRaw = request.headers.get('content-length');
	if (contentLengthRaw) {
		const contentLength = Number.parseInt(contentLengthRaw, 10);
		const isStructuredBody =
			contentType.includes('application/json') || contentType.includes('multipart/form-data');
		const precheckCap = isStructuredBody ? 25 * 1024 * 1024 : MAX_IMAGE_BYTES;
		if (Number.isFinite(contentLength) && contentLength > precheckCap) {
			return payloadTooLargeResponse();
		}
	}

	try {
		if (contentType.includes('application/json')) {
			const body = await request.json();
			const base64Data = body.dataBase64 || body.data;
			if (typeof base64Data !== 'string') {
				return json(
					{ error: 'Bad Request', message: 'Missing dataBase64 in JSON payload' },
					{ status: 400 }
				);
			}
			const bytes = new Uint8Array(Buffer.from(base64Data, 'base64'));
			if (bytes.byteLength > MAX_IMAGE_BYTES) return payloadTooLargeResponse();
			const mimeType = body.mimeType || 'image/jpeg';
			const stored = ImageStore.storeImage(bytes, mimeType, body.hash || expectedHash);
			return json(
				{
					hash: stored.sha256Hash,
					mimeType: stored.mimeType,
					sizeBytes: stored.sizeBytes,
					url: `/api/v1/images/${stored.sha256Hash}`
				},
				{ status: 201 }
			);
		}

		if (contentType.includes('multipart/form-data')) {
			const formData = await request.formData();
			const file = formData.get('file') || formData.get('image');
			const formHash = (formData.get('hash') as string | null) || expectedHash;
			if (!(file instanceof File)) {
				return json(
					{ error: 'Bad Request', message: 'Multipart form must contain a "file" or "image" field' },
					{ status: 400 }
				);
			}
			const bytes = new Uint8Array(await file.arrayBuffer());
			if (bytes.byteLength > MAX_IMAGE_BYTES) return payloadTooLargeResponse();
			const stored = ImageStore.storeImage(bytes, file.type || 'image/jpeg', formHash);
			return json(
				{
					hash: stored.sha256Hash,
					mimeType: stored.mimeType,
					sizeBytes: stored.sizeBytes,
					url: `/api/v1/images/${stored.sha256Hash}`
				},
				{ status: 201 }
			);
		}

		// Raw binary upload
		const bytes = new Uint8Array(await request.arrayBuffer());
		if (bytes.byteLength === 0) {
			return json({ error: 'Bad Request', message: 'Empty image body' }, { status: 400 });
		}
		if (bytes.byteLength > MAX_IMAGE_BYTES) return payloadTooLargeResponse();
		const mimeType =
			contentType === 'application/octet-stream' ? 'image/jpeg' : contentType.split(';')[0].trim();
		const stored = ImageStore.storeImage(bytes, mimeType, expectedHash);

		return json(
			{
				hash: stored.sha256Hash,
				mimeType: stored.mimeType,
				sizeBytes: stored.sizeBytes,
				url: `/api/v1/images/${stored.sha256Hash}`
			},
			{ status: 201 }
		);
	} catch (err) {
		return json(
			{
				error: 'Unprocessable Entity',
				message: err instanceof Error ? err.message : 'Failed to store image'
			},
			{ status: 422 }
		);
	}
};
