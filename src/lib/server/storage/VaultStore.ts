// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createHash } from 'node:crypto';
import {
	existsSync,
	mkdirSync,
	readFileSync,
	renameSync,
	unlinkSync,
	writeFileSync
} from 'node:fs';
import { basename, join } from 'node:path';
import { invalidateSlowMetricsCache } from '../metrics';
import { isTestEnvironment } from '../utils/runtimeEnv';

export const MAX_VAULT_BYTES = 64 * 1024 * 1024;
export const MAX_VAULT_SNAPSHOTS = 3;
const VAULT_MAGIC_HEADER = Buffer.from('OMNIXBAK', 'ascii');
const SHA256_HEX_RE = /^[a-f0-9]{64}$/;

export class VaultValidationError extends Error {
	readonly status: number;

	constructor(message: string, status = 400) {
		super(message);
		this.name = 'VaultValidationError';
		this.status = status;
	}
}

export interface VaultSnapshotMetadata {
	id: string;
	uploadedAt: string;
	sizeBytes: number;
	sha256: string;
	keyFingerprint: string | null;
	fileName?: string;
}

export interface VaultStatus {
	available: boolean;
	uploadedAt: string | null;
	sizeBytes: number | null;
	sha256: string | null;
	keyFingerprint: string | null;
	snapshotCount: number;
}

export interface VaultUploadResult {
	status: 'ok';
	uploadedAt: string;
	sizeBytes: number;
	sha256: string;
	keyFingerprint: string | null;
}

let snapshotSeq = 0;
const memorySnapshots: Array<{ meta: VaultSnapshotMetadata; bytes: Uint8Array }> = [];

function getVaultDir(): string {
	return process.env.BACKUP_VAULT_DIR || './data/backup-vault';
}

function getManifestPath(): string {
	return join(getVaultDir(), 'manifest.json');
}

function isTestMode(): boolean {
	return isTestEnvironment();
}

function writeFileAtomic(targetPath: string, data: Uint8Array | string): void {
	const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
	writeFileSync(tmpPath, data);
	renameSync(tmpPath, targetPath);
}

function readDiskManifest(): VaultSnapshotMetadata[] {
	const manifestPath = getManifestPath();
	if (!existsSync(manifestPath)) return [];
	try {
		const raw = readFileSync(manifestPath, 'utf8');
		const parsed = JSON.parse(raw) as { snapshots?: unknown };
		if (!Array.isArray(parsed?.snapshots)) return [];
		const dir = getVaultDir();
		return parsed.snapshots
			.filter((entry): entry is VaultSnapshotMetadata => {
				if (!entry || typeof entry !== 'object') return false;
				const candidate = entry as Partial<VaultSnapshotMetadata>;
				if (
					typeof candidate.id !== 'string' ||
					typeof candidate.uploadedAt !== 'string' ||
					typeof candidate.sizeBytes !== 'number' ||
					typeof candidate.sha256 !== 'string' ||
					typeof candidate.fileName !== 'string'
				) {
					return false;
				}
				const safeName = basename(candidate.fileName);
				if (safeName !== candidate.fileName || !safeName.endsWith('.omnixbak')) {
					return false;
				}
				return existsSync(join(dir, safeName));
			})
			.slice(0, MAX_VAULT_SNAPSHOTS);
	} catch {
		return [];
	}
}

export class VaultStore {
	static clearForTesting(): void {
		memorySnapshots.length = 0;
		snapshotSeq = 0;
		invalidateSlowMetricsCache();
	}

	static storeSnapshot(
		bytes: Uint8Array,
		expectedSha256?: string,
		keyFingerprint?: string
	): VaultUploadResult {
		if (bytes.byteLength === 0) {
			throw new VaultValidationError('Empty backup vault payload', 400);
		}
		if (bytes.byteLength > MAX_VAULT_BYTES) {
			throw new VaultValidationError(
				`Backup archive exceeds maximum allowed size of ${MAX_VAULT_BYTES} bytes`,
				413
			);
		}
		if (
			bytes.byteLength < VAULT_MAGIC_HEADER.byteLength ||
			!Buffer.from(bytes.subarray(0, VAULT_MAGIC_HEADER.byteLength)).equals(VAULT_MAGIC_HEADER)
		) {
			throw new VaultValidationError(
				'Invalid backup archive: missing OMNIXBAK magic header',
				400
			);
		}

		const computedSha256 = createHash('sha256').update(bytes).digest('hex');
		if (expectedSha256 !== undefined && expectedSha256.trim() !== '') {
			const normalizedExpected = expectedSha256.trim().toLowerCase();
			if (!SHA256_HEX_RE.test(normalizedExpected)) {
				throw new VaultValidationError('Invalid X-Backup-Sha256 header format', 400);
			}
			if (normalizedExpected !== computedSha256) {
				throw new VaultValidationError(
					`SHA-256 mismatch: expected ${normalizedExpected}, computed ${computedSha256}`,
					400
				);
			}
		}

		const normalizedFingerprint = keyFingerprint?.trim().slice(0, 128) || null;
		const nowMs = Date.now();
		snapshotSeq += 1;
		const id = `vault_${nowMs}_${snapshotSeq}`;
		const uploadedAt = new Date(nowMs).toISOString();
		const meta: VaultSnapshotMetadata = {
			id,
			uploadedAt,
			sizeBytes: bytes.byteLength,
			sha256: computedSha256,
			keyFingerprint: normalizedFingerprint
		};

		if (isTestMode()) {
			const copy = new Uint8Array(bytes.byteLength);
			copy.set(bytes);
			memorySnapshots.unshift({ meta, bytes: copy });
			if (memorySnapshots.length > MAX_VAULT_SNAPSHOTS) {
				memorySnapshots.length = MAX_VAULT_SNAPSHOTS;
			}
		} else {
			const dir = getVaultDir();
			mkdirSync(dir, { recursive: true });
			const fileName = `${id}.omnixbak`;
			writeFileAtomic(join(dir, fileName), bytes);

			const current = readDiskManifest();
			const updated = [{ ...meta, fileName }, ...current];
			const evicted = updated.slice(MAX_VAULT_SNAPSHOTS);
			const retained = updated.slice(0, MAX_VAULT_SNAPSHOTS);
			writeFileAtomic(getManifestPath(), JSON.stringify({ snapshots: retained }, null, 2));

			for (const old of evicted) {
				if (old.fileName) {
					try {
						const safeName = basename(old.fileName);
						unlinkSync(join(dir, safeName));
					} catch {}
				}
			}
		}

		invalidateSlowMetricsCache();

		return {
			status: 'ok',
			uploadedAt: meta.uploadedAt,
			sizeBytes: meta.sizeBytes,
			sha256: meta.sha256,
			keyFingerprint: meta.keyFingerprint
		};
	}

	static getStatus(): VaultStatus {
		if (isTestMode()) {
			const newest = memorySnapshots[0]?.meta;
			if (!newest) {
				return {
					available: false,
					uploadedAt: null,
					sizeBytes: null,
					sha256: null,
					keyFingerprint: null,
					snapshotCount: 0
				};
			}
			return {
				available: true,
				uploadedAt: newest.uploadedAt,
				sizeBytes: newest.sizeBytes,
				sha256: newest.sha256,
				keyFingerprint: newest.keyFingerprint,
				snapshotCount: memorySnapshots.length
			};
		}

		const snapshots = readDiskManifest();
		const newest = snapshots[0];
		if (!newest) {
			return {
				available: false,
				uploadedAt: null,
				sizeBytes: null,
				sha256: null,
				keyFingerprint: null,
				snapshotCount: 0
			};
		}
		return {
			available: true,
			uploadedAt: newest.uploadedAt,
			sizeBytes: newest.sizeBytes,
			sha256: newest.sha256,
			keyFingerprint: newest.keyFingerprint,
			snapshotCount: snapshots.length
		};
	}

	static getLatest(): { meta: VaultSnapshotMetadata; bytes: Uint8Array } | null {
		if (isTestMode()) {
			const newest = memorySnapshots[0];
			if (!newest) return null;
			return newest;
		}

		const snapshots = readDiskManifest();
		const newest = snapshots[0];
		if (!newest?.fileName) return null;
		const safeName = basename(newest.fileName);
		const filePath = join(getVaultDir(), safeName);
		if (!existsSync(filePath)) return null;
		const buf = readFileSync(filePath);
		return {
			meta: newest,
			bytes: new Uint8Array(buf)
		};
	}

	static getTotalVaultBytes(): number {
		if (isTestMode()) {
			return memorySnapshots.reduce((sum, entry) => sum + entry.meta.sizeBytes, 0);
		}
		const snapshots = readDiskManifest();
		return snapshots.reduce((sum, entry) => sum + entry.sizeBytes, 0);
	}
}
