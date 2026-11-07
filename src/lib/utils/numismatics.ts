import type { ListingItemDetails } from '$lib/server/adapters/StoreAdapter';

/**
 * Mapping of canonical/raw British face values and denominations
 * to readable Title Case denomination names.
 */
export const GB_INSCRIPTIONS: Record<string, string> = {
	'1 Farthing': 'One Farthing',
	'Farthing': 'One Farthing',
	'1/4d': 'One Farthing',
	'¼d': 'One Farthing',
	'½d': 'Half Penny',
	'1/2d': 'Half Penny',
	'Halfpenny': 'Half Penny',
	'1d': 'One Penny',
	'Penny': 'One Penny',
	'3d': 'Threepence',
	'Threepence': 'Threepence',
	'4d': 'Fourpence',
	'Fourpence': 'Fourpence',
	'Groat': 'Fourpence',
	'6d': 'Sixpence',
	'Sixpence': 'Sixpence',
	'1/-': 'One Shilling',
	'1 Shilling': 'One Shilling',
	'Shilling': 'One Shilling',
	'2/-': 'Two Shillings',
	'2 Shillings': 'Two Shillings',
	'Florin': 'Two Shillings',
	'2/6': 'Half Crown',
	'Half Crown': 'Half Crown',
	'5/-': 'Five Shillings',
	'5 Shillings': 'Five Shillings',
	'Crown': 'Five Shillings',
	'1 Crown': 'Five Shillings',
	'½p': 'Half Penny',
	'1/2p': 'Half Penny',
	'1p': 'One Penny',
	'2p': 'Two Pence',
	'5p': 'Five Pence',
	'10p': 'Ten Pence',
	'20p': 'Twenty Pence',
	'50p': 'Fifty Pence',
	'£1': 'One Pound',
	'1 Pound': 'One Pound',
	'£2': 'Two Pounds',
	'2 Pounds': 'Two Pounds',
	'£5': 'Five Pounds',
	'5 Pounds': 'Five Pounds'
};

const LOWERCASE_WORDS = new Set([
	'a',
	'an',
	'and',
	'at',
	'by',
	'for',
	'in',
	'of',
	'on',
	'the',
	'to',
	'with'
]);

const UPPERCASE_TOKENS = new Set([
	'II',
	'III',
	'IV',
	'VI',
	'VII',
	'VIII',
	'IX',
	'XI',
	'XII',
	'XX',
	'XXI',
	'UK',
	'GB',
	'USA',
	'UN',
	'FAO',
	'WWI',
	'WWII',
	'WW2'
]);

function toTitleCaseIfAllCaps(text: string): string {
	const trimmed = text.trim();
	if (!trimmed) return '';
	// Convert to Title Case if the string contains letters and is entirely uppercase
	if (/[A-Z]/.test(trimmed) && trimmed === trimmed.toUpperCase()) {
		return trimmed
			.toLowerCase()
			.replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
	}
	return trimmed;
}

/**
 * Formats collector notes and additional text (e.g., "CALCUTTA MINT", "ONE OF THE LOWER MINTAGES",
 * "150TH ANNIV. OF REMOVAL OF SPANISH VICEROY") into clean, readable Title Case while preserving
 * mintmark letters, Roman numerals, acronyms, and already-mixed-case strings.
 */
export function formatCollectorNote(text?: string | null): string {
	if (!text) return '';
	const trimmed = text.trim();
	if (!trimmed) return '';

	const isAllUpper = /[A-Z]/.test(trimmed) && trimmed === trimmed.toUpperCase();
	const isAllLower = /[a-z]/.test(trimmed) && trimmed === trimmed.toLowerCase();

	if (!isAllUpper && !isAllLower) {
		return trimmed;
	}

	const words = trimmed.split(/\s+/);
	return words
		.map((word, index) => {
			const cleanAlpha = word.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
			if (UPPERCASE_TOKENS.has(cleanAlpha)) {
				return word.toUpperCase();
			}
			// Ordinal numbers like 1ST, 2ND, 3RD, 150TH
			if (/^\d+(ST|ND|RD|TH)$/i.test(cleanAlpha)) {
				return word.toLowerCase();
			}
			const lower = word.toLowerCase();
			if (index > 0 && LOWERCASE_WORDS.has(lower)) {
				return lower;
			}
			return lower.replace(/[a-z]/, (ch) => ch.toUpperCase());
		})
		.join(' ');
}

/**
 * Resolves the collector note / variety / mintmark text to display on item cards.
 * Prioritizes `item.additionalText` (or `sellerNotes`), falling back to `item.attributes.Notes`.
 */
export function getDisplayCollectorNote(item?: Partial<ListingItemDetails> | null): string {
	if (!item) return '';
	const rawNote =
		item.additionalText ||
		item.sellerNotes ||
		(item.attributes?.Notes as string | undefined) ||
		(item.attributes?.notes as string | undefined);
	if (!rawNote || typeof rawNote !== 'string') return '';
	return formatCollectorNote(rawNote);
}

const FULL_GRADE_NAMES: Record<string, string> = {
	POOR: 'Poor',
	FAIR: 'Fair',
	AG: 'About Good',
	G: 'Good',
	VG: 'Very Good',
	NF: 'Near Fine',
	F: 'Fine',
	GF: 'Good Fine',
	NVF: 'Near Very Fine',
	VF: 'Very Fine',
	GVF: 'Good Very Fine',
	NEF: 'Near Extremely Fine',
	EF: 'Extremely Fine',
	GEF: 'Good Extremely Fine',
	AUNC: 'About Uncirculated',
	UNC: 'Uncirculated',
	BU: 'Brilliant Uncirculated',
	PF: 'Proof',
	PROOF: 'Proof',
	CIRC: 'Circulated'
};

const COMPACT_GRADE_NAMES: Record<string, string> = {
	POOR: 'Poor',
	FAIR: 'Fair',
	AG: 'AG',
	G: 'Good',
	VG: 'VG',
	NF: 'Near Fine',
	F: 'Fine',
	GF: 'Good Fine',
	NVF: 'NVF',
	VF: 'Very Fine',
	GVF: 'GVF',
	NEF: 'NEF',
	EF: 'EF',
	GEF: 'GEF',
	AUNC: 'AUNC',
	UNC: 'Unc',
	BU: 'BU',
	PF: 'Proof',
	PROOF: 'Proof',
	CIRC: 'Circulated'
};

/**
 * Resolves a human-readable grade label for catalog cards.
 * When `compact` is false (no collector note on the line), returns the full grade name
 * (e.g., "Fine", "Very Fine", "Brilliant Uncirculated").
 * When `compact` is true (sharing the line with a collector note), uses shorter labels for
 * long compound grades so the note has plenty of room.
 */
export function getDisplayGradeLabel(
	item?: Partial<ListingItemDetails> | null,
	compact: boolean = false
): string {
	if (!item) return '';
	if (item.certification?.service && item.certification.service !== 'RAW') {
		return `${item.certification.service} ${item.certification.grade || ''}`.trim();
	}
	const code = (item.conditionCode || '').trim().toUpperCase();
	if (code) {
		const map = compact ? COMPACT_GRADE_NAMES : FULL_GRADE_NAMES;
		if (map[code]) return map[code];
		return item.conditionCode!.trim();
	}
	return item.conditionName || '';
}

/**
 * Resolves the primary face value inscription to display on catalog cards, lightbox, and headers.
 * Prioritizes explicitly provided `faceValueInscription`.
 * Falls back to numismatic inscription dictionary for British items if raw `faceValue` (e.g. "1d") was provided.
 * Falls back to `faceValue` or `title` as ultimate safeguard.
 */
export function getDisplayFaceValue(item?: Partial<ListingItemDetails> | null): string {
	if (!item) return '';

	if (item.faceValueInscription && item.faceValueInscription.trim()) {
		return toTitleCaseIfAllCaps(item.faceValueInscription);
	}

	const fv = (item.faceValue || '').trim();
	const country = (item.countryName || item.countryCode || '').toLowerCase().trim();

	if (country === 'great britain' || country === 'united kingdom' || country === 'uk' || country === 'gb') {
		if (fv && GB_INSCRIPTIONS[fv]) {
			return GB_INSCRIPTIONS[fv];
		}
	}

	return toTitleCaseIfAllCaps(fv) || item.title || '';
}

const KNOWN_MULTIWORD_COUNTRIES = [
	'great britain',
	'united kingdom',
	'united states',
	'south africa',
	'new zealand',
	'isle of man',
	'east africa',
	'central africa',
	'west africa',
	'hong kong',
	'czech republic',
	'saudi arabia',
	'sri lanka',
	'costa rica',
	'puerto rico',
	'sierra leone',
	'papua new guinea',
	'trinidad & tobago',
	'dominican republic',
	'falkland islands',
	'cayman islands',
	'cook islands',
	'solomon islands',
	'british virgin islands',
	'british west africa',
	'british caribbean',
	'east caribbean',
	'french indo-china',
	'french west africa',
	'french polynesia',
	'german east africa',
	'saint helena',
	'st helena',
	'st. helena',
	'channel islands'
];

/**
 * Ensures a coin/numismatic item title has the year before the face value / denomination:
 * e.g. "Great Britain Half Crown 1944 (GVF)" -> "Great Britain 1944 Half Crown (GVF)"
 * e.g. "Bahrain 5 Fils 1965" -> "Bahrain 1965 5 Fils"
 * Preserves titles that already place the year first or before denomination.
 */
export function formatNumismaticTitle(title?: string | null): string {
	if (!title || typeof title !== 'string') return '';
	const trimmed = title.trim();

	// If starts with year (e.g. "1902 Great Britain..."), already has year first
	if (/^\b(1[6-9]\d\d|20\d\d)\b/.test(trimmed)) {
		return trimmed;
	}

	const match = trimmed.match(/^(.*?)\s+\b(1[6-9]\d\d|20\d\d)\b(\s*(?:\([^)]+\)|[-—].*))?$/);
	if (!match) {
		return trimmed;
	}

	const [, beforeYear, year, suffix = ''] = match;
	const cleanBefore = beforeYear.trim();

	// Check if cleanBefore already has a year in it
	if (/\b(1[6-9]\d\d|20\d\d)\b/.test(cleanBefore)) {
		return trimmed;
	}

	const lower = cleanBefore.toLowerCase();
	let matchedCountry: string | null = null;

	for (const c of KNOWN_MULTIWORD_COUNTRIES) {
		if (lower === c || lower.startsWith(c + ' ')) {
			matchedCountry = cleanBefore.slice(0, c.length);
			break;
		}
	}

	if (!matchedCountry) {
		const firstSpace = cleanBefore.indexOf(' ');
		if (firstSpace > 0) {
			matchedCountry = cleanBefore.slice(0, firstSpace);
		}
	}

	if (!matchedCountry) {
		return trimmed;
	}

	const faceValue = cleanBefore.slice(matchedCountry.length).trim();
	if (!faceValue) {
		return trimmed;
	}

	return `${matchedCountry} ${year} ${faceValue}${suffix}`;
}
