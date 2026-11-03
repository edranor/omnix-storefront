import type { ListingItemDetails } from '$lib/server/adapters/StoreAdapter';

/**
 * Mapping of canonical/raw British face values and denominations
 * to physical coin inscriptions as struck on the specimens.
 */
export const GB_INSCRIPTIONS: Record<string, string> = {
	'1 Farthing': 'ONE FARTHING',
	'Farthing': 'ONE FARTHING',
	'1/4d': 'ONE FARTHING',
	'¼d': 'ONE FARTHING',
	'½d': 'HALF PENNY',
	'1/2d': 'HALF PENNY',
	'Halfpenny': 'HALF PENNY',
	'1d': 'ONE PENNY',
	'Penny': 'ONE PENNY',
	'3d': 'THREEPENCE',
	'Threepence': 'THREEPENCE',
	'4d': 'FOURPENCE',
	'Fourpence': 'FOURPENCE',
	'Groat': 'FOURPENCE',
	'6d': 'SIXPENCE',
	'Sixpence': 'SIXPENCE',
	'1/-': 'ONE SHILLING',
	'1 Shilling': 'ONE SHILLING',
	'Shilling': 'ONE SHILLING',
	'2/-': 'TWO SHILLINGS',
	'2 Shillings': 'TWO SHILLINGS',
	'Florin': 'TWO SHILLINGS',
	'2/6': 'HALF CROWN',
	'Half Crown': 'HALF CROWN',
	'5/-': 'FIVE SHILLINGS',
	'5 Shillings': 'FIVE SHILLINGS',
	'Crown': 'FIVE SHILLINGS',
	'1 Crown': 'FIVE SHILLINGS',
	'½p': 'HALF PENNY',
	'1/2p': 'HALF PENNY',
	'1p': 'ONE PENNY',
	'2p': 'TWO PENCE',
	'5p': 'FIVE PENCE',
	'10p': 'TEN PENCE',
	'20p': 'TWENTY PENCE',
	'50p': 'FIFTY PENCE',
	'£1': 'ONE POUND',
	'1 Pound': 'ONE POUND',
	'£2': 'TWO POUNDS',
	'2 Pounds': 'TWO POUNDS',
	'£5': 'FIVE POUNDS',
	'5 Pounds': 'FIVE POUNDS'
};

/**
 * Resolves the primary face value inscription to display on catalog cards, lightbox, and headers.
 * Prioritizes explicitly provided `faceValueInscription`.
 * Falls back to numismatic inscription dictionary for British specimens if raw `faceValue` (e.g. "1d") was provided.
 * Falls back to `faceValue` or `title` as ultimate safeguard.
 */
export function getDisplayFaceValue(item?: Partial<ListingItemDetails> | null): string {
	if (!item) return '';

	if (item.faceValueInscription && item.faceValueInscription.trim()) {
		return item.faceValueInscription.trim();
	}

	const fv = (item.faceValue || '').trim();
	const country = (item.countryName || item.countryCode || '').toLowerCase().trim();

	if (country === 'great britain' || country === 'united kingdom' || country === 'uk' || country === 'gb') {
		if (fv && GB_INSCRIPTIONS[fv]) {
			return GB_INSCRIPTIONS[fv];
		}
	}

	return fv || item.title || '';
}
