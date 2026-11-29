// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq, inArray } from 'drizzle-orm';
import { getDb } from '../db';
import { images } from '../db/schema';
import { invalidateSlowMetricsCache } from '../metrics';
import { isTestEnvironment } from '../utils/runtimeEnv';

const memoryBlobs = new Map<string, { data: Uint8Array; mimeType: string }>();

function getStorageDir(): string {
	return process.env.IMAGE_STORAGE_DIR || './data/images';
}

function isTestMode(): boolean {
	return isTestEnvironment();
}

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
	'image/jpeg',
	'image/png',
	'image/webp',
	'image/gif'
]);

/**
 * Inspects leading magic bytes to verify actual binary image format.
 * Returns the canonical MIME type or null if bytes do not match a supported raster image format.
 */
export function detectImageMimeFromMagicBytes(bytes: Uint8Array): string | null {
	if (!bytes || bytes.byteLength < 3) return null;

	// JPEG: FF D8 FF
	if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
		return 'image/jpeg';
	}

	// PNG: 89 50 4E 47 0D 0A 1A 0A
	if (
		bytes.byteLength >= 8 &&
		bytes[0] === 0x89 &&
		bytes[1] === 0x50 &&
		bytes[2] === 0x4e &&
		bytes[3] === 0x47 &&
		bytes[4] === 0x0d &&
		bytes[5] === 0x0a &&
		bytes[6] === 0x1a &&
		bytes[7] === 0x0a
	) {
		return 'image/png';
	}

	// GIF: GIF87a or GIF89a
	if (
		bytes.byteLength >= 6 &&
		bytes[0] === 0x47 &&
		bytes[1] === 0x49 &&
		bytes[2] === 0x46 &&
		bytes[3] === 0x38 &&
		(bytes[4] === 0x37 || bytes[4] === 0x39) &&
		bytes[5] === 0x61
	) {
		return 'image/gif';
	}

	// WebP: RIFF....WEBP
	if (
		bytes.byteLength >= 12 &&
		bytes[0] === 0x52 &&
		bytes[1] === 0x49 &&
		bytes[2] === 0x46 &&
		bytes[3] === 0x46 &&
		bytes[8] === 0x57 &&
		bytes[9] === 0x45 &&
		bytes[10] === 0x42 &&
		bytes[11] === 0x50
	) {
		return 'image/webp';
	}

	return null;
}

export class ImageStore {
	static computeSha256(bytes: Uint8Array): string {
		return createHash('sha256').update(bytes).digest('hex');
	}

	static checkMissingHashes(hashes: string[]): string[] {
		const normalized = hashes.map((h) => h.trim().toLowerCase()).filter(Boolean);
		if (normalized.length === 0) return [];

		const db = getDb();
		const existingRows = db
			.select({ sha256Hash: images.sha256Hash })
			.from(images)
			.where(inArray(images.sha256Hash, normalized))
			.all();

		const existingSet = new Set(existingRows.map((r) => r.sha256Hash.toLowerCase()));
		return normalized.filter((h) => !existingSet.has(h));
	}

	static storeImage(
		bytes: Uint8Array,
		mimeType = 'image/jpeg',
		expectedHash?: string
	): { sha256Hash: string; sizeBytes: number; mimeType: string; storageKey: string } {
		const cleanMimeType = mimeType.split(';')[0].trim().toLowerCase();
		if (!ALLOWED_IMAGE_MIME_TYPES.has(cleanMimeType)) {
			throw new Error(`Unsupported or unsafe image MIME type "${cleanMimeType}". Allowed types: image/jpeg, image/png, image/webp, image/gif`);
		}

		const detectedMime = detectImageMimeFromMagicBytes(bytes);
		if (!detectedMime) {
			throw new Error(
				'Invalid image content: file magic bytes do not match a supported image format (JPEG, PNG, WebP, GIF).'
			);
		}
		const verifiedMimeType = detectedMime;

		const computedHash = this.computeSha256(bytes);
		const normalizedExpected = expectedHash?.trim().toLowerCase();

		if (normalizedExpected && normalizedExpected !== computedHash) {
			throw new Error(
				`SHA-256 mismatch: expected ${normalizedExpected}, computed ${computedHash}`
			);
		}

		const storageKey = `sha256/${computedHash.slice(0, 2)}/${computedHash}`;
		const now = new Date().toISOString();

		if (isTestMode()) {
			memoryBlobs.set(computedHash, { data: bytes, mimeType: verifiedMimeType });
		} else {
			const dir = join(getStorageDir(), computedHash.slice(0, 2));
			mkdirSync(dir, { recursive: true });
			writeFileSync(join(dir, computedHash), bytes);
		}

		const db = getDb();
		const existing = db
			.select()
			.from(images)
			.where(eq(images.sha256Hash, computedHash))
			.get();

		if (!existing) {
			db.insert(images)
				.values({
					sha256Hash: computedHash,
					mimeType: verifiedMimeType,
					sizeBytes: bytes.byteLength,
					storageKey,
					createdAt: now
				})
				.run();
			invalidateSlowMetricsCache();
		}

		return {
			sha256Hash: computedHash,
			sizeBytes: bytes.byteLength,
			mimeType: verifiedMimeType,
			storageKey
		};
	}

	static getImage(sha256Hash: string): { data: Uint8Array; mimeType: string } | null {
		const hash = sha256Hash.trim().toLowerCase();
		if (!/^[0-9a-f]{64}$/i.test(hash)) {
			return null;
		}

		const db = getDb();
		const meta = db.select().from(images).where(eq(images.sha256Hash, hash)).get();

		if (meta) {
			if (isTestMode()) {
				const mem = memoryBlobs.get(hash);
				if (mem) return mem;
			} else {
				const filePath = join(getStorageDir(), hash.slice(0, 2), hash);
				if (existsSync(filePath)) {
					return {
						data: new Uint8Array(readFileSync(filePath)),
						mimeType: meta.mimeType
					};
				}
			}
		}

		return null;
	}

	static clearMemoryForTesting(): void {
		memoryBlobs.clear();
	}
}
