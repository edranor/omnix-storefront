// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

export interface SyncStreamMessage {
	type:
		| 'CUSTOMER_UPDATED'
		| 'INVOICE_APPROVAL_REQUESTED'
		| 'ORDER_CREATED'
		| 'ORDER_UPDATED'
		| 'INQUIRY_RECEIVED'
		| 'PING';
	entityId?: string;
	timestamp: string;
}

type SyncListener = (msg: SyncStreamMessage) => void;

const listeners = new Set<SyncListener>();

export function subscribeSyncStream(listener: SyncListener): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

export function notifyBackofficeSync(
	type: SyncStreamMessage['type'],
	entityId?: string
): void {
	const msg: SyncStreamMessage = {
		type,
		entityId,
		timestamp: new Date().toISOString()
	};
	for (const listener of listeners) {
		try {
			listener(msg);
		} catch {
			// Ignore broken listener
		}
	}
}
