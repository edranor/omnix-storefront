// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { randomBytes } from 'node:crypto';

const ENCODING = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford's Base32
const TIME_LEN = 10;
const RANDOM_LEN = 16;

let lastTime = 0;
let lastRandom: number[] = [];

function encodeTime(now: number, len: number): string {
	let str = '';
	let t = now;
	for (let i = len; i > 0; i--) {
		const mod = t % 32;
		str = ENCODING.charAt(mod) + str;
		t = (t - mod) / 32;
	}
	return str;
}

function encodeRandom(len: number, now: number): string {
	if (now === lastTime && lastRandom.length === len) {
		// Monotonic increment within the same millisecond
		for (let i = len - 1; i >= 0; i--) {
			if (lastRandom[i] < 31) {
				lastRandom[i]++;
				break;
			}
			lastRandom[i] = 0;
		}
	} else {
		lastTime = now;
		const bytes = randomBytes(len);
		lastRandom = Array.from(bytes, (b) => b & 31);
	}
	return lastRandom.map((v) => ENCODING.charAt(v)).join('');
}

/**
 * Generates a monotonically sortable 26-character ULID, optionally prefixed (e.g. `evt_`, `lst_`).
 */
export function createUlid(prefix = '', timestampMs = Date.now()): string {
	const timePart = encodeTime(timestampMs, TIME_LEN);
	const randPart = encodeRandom(RANDOM_LEN, timestampMs);
	const ulid = `${timePart}${randPart}`;
	return prefix ? `${prefix}${ulid}` : ulid;
}
