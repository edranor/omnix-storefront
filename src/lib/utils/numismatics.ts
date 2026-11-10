import type { ListingItemDetails } from '$lib/server/adapters/StoreAdapter';

/**
 * Mapping of canonical/raw British face values and denominations
 * to readable Title Case denomination names.
 */
export const GB_INSCRIPTIONS: Record<string, string> = {
	'1 Farthing': 'Farthing',
	'Farthing': 'Farthing',
	'One Farthing': 'Farthing',
	'1/4d': 'Farthing',
	'¼d': 'Farthing',
	'½d': 'Halfpenny',
	'1/2d': 'Halfpenny',
	'Halfpenny': 'Halfpenny',
	'Half Penny': 'Halfpenny',
	'1d': 'Penny',
	'Penny': 'Penny',
	'One Penny': 'Penny',
	'3d': 'Threepence',
	'Threepence': 'Threepence',
	'4d': 'Fourpence',
	'Fourpence': 'Fourpence',
	'Groat': 'Fourpence',
	'6d': 'Sixpence',
	'Sixpence': 'Sixpence',
	'1/-': 'Shilling',
	'1 Shilling': 'Shilling',
	'One Shilling': 'Shilling',
	'Shilling': 'Shilling',
	'2/-': 'Two Shillings',
	'2 Shillings': 'Two Shillings',
	'Florin': 'Two Shillings',
	'2/6': 'Half Crown',
	'Half Crown': 'Half Crown',
	'5/-': 'Crown',
	'5 Shillings': 'Crown',
	'Crown': 'Crown',
	'1 Crown': 'Crown',
	'One Crown': 'Crown',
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

	const rawInscription = item.faceValueInscription && item.faceValueInscription.trim();
	if (rawInscription) {
		const titleCased = toTitleCaseIfAllCaps(rawInscription);
		if (GB_INSCRIPTIONS[titleCased]) {
			return GB_INSCRIPTIONS[titleCased];
		}
		if (/^1\s+Farthing$/i.test(titleCased) || /^One\s+Farthing$/i.test(titleCased)) {
			return 'Farthing';
		}
		if (/^1\s+Shilling$/i.test(titleCased) || /^One\s+Shilling$/i.test(titleCased)) {
			return 'Shilling';
		}
		if (/^One\s+Penny$/i.test(titleCased)) {
			return 'Penny';
		}
		return titleCased;
	}

	const fv = (item.faceValue || '').trim();
	const country = (item.countryName || item.countryCode || '').toLowerCase().trim();

	if (country === 'great britain' || country === 'united kingdom' || country === 'uk' || country === 'gb') {
		if (fv && GB_INSCRIPTIONS[fv]) {
			return GB_INSCRIPTIONS[fv];
		}
	}

	if (fv) {
		if (GB_INSCRIPTIONS[fv]) {
			return GB_INSCRIPTIONS[fv];
		}
		if (/^1\s+Farthing$/i.test(fv) || /^One\s+Farthing$/i.test(fv)) {
			return 'Farthing';
		}
		if (/^1\s+Shilling$/i.test(fv) || /^One\s+Shilling$/i.test(fv)) {
			return 'Shilling';
		}
		if (/^One\s+Penny$/i.test(fv)) {
			return 'Penny';
		}
	}

	return toTitleCaseIfAllCaps(fv) || item.title || '';
}

const KNOWN_MULTIWORD_COUNTRIES = [
	'british virgin islands',
	'british caribbean territories',
	'british caribbean terr',
	'british caribbean',
	'british west africa',
	'british north borneo',
	'british guiana',
	'british honduras',
	'british india',
	'cayman islands',
	'central african republic',
	'central africa',
	'channel islands',
	'china peoples rep',
	'china republic',
	'cook islands',
	'cook island',
	'costa rica',
	'czech slovak fed rep',
	'czech socialist republic',
	'czech republic',
	'dominican republic',
	'east caribbean states',
	'east caribbean',
	'east africa',
	'east germany',
	'el salvador',
	'equatorial guinea',
	'falkland islands',
	'faroe islands',
	'french equatorial africa',
	'french indo-china',
	'french polynesia',
	'french somaliland',
	'french west africa',
	'german east africa',
	'great britain',
	'hong kong',
	'india states',
	'isle of man',
	'ivory coast',
	'malaya & british borneo',
	'marshall islands',
	'netherlands antilles',
	'netherlands east indies',
	'new caledonia',
	'new hebrides',
	'new zealand',
	'north korea',
	'north vietnam',
	'northern ireland',
	'papua new guinea',
	'puerto rico',
	'rhodesia & nyasaland',
	'saint helena',
	'san marino',
	'sao tome & principe',
	'saudi arabia',
	'sierra leone',
	'solomon islands',
	'south africa',
	'south arabia',
	'south korea',
	'south vietnam',
	'southern rhodesia',
	'soviet union',
	'sri lanka',
	'st. helena & ascension',
	'st helena & ascension',
	'st. helena',
	'st helena',
	'straits settlements',
	'trinidad & tobago',
	'trinidad and tobago',
	'turks & caicos',
	'united arab emirates',
	'united kingdom',
	'united states',
	'vatican city',
	'west africa',
	'west germany',
	'western samoa'
].sort((a, b) => b.length - a.length);

/**
 * Normalizes pre-decimal single-unit denominations like:
 * "One Farthing" / "1 Farthing" -> "Farthing"
 * "One Shilling" / "1 Shilling" -> "Shilling"
 * "One Penny" -> "Penny"
 * "Half Penny" -> "Halfpenny"
 * "One Crown" / "1 Crown" -> "Crown"
 */
export function normalizeDenominationName(denomination?: string | null): string {
	if (!denomination || typeof denomination !== 'string') return '';
	const trimmed = denomination.trim();
	if (/^(?:1|One)\s+Farthing$/i.test(trimmed)) return 'Farthing';
	if (/^(?:1|One)\s+Shilling$/i.test(trimmed)) return 'Shilling';
	if (/^(?:1|One)\s+Penny$/i.test(trimmed)) return 'Penny';
	if (/^Half\s+Penny$/i.test(trimmed)) return 'Halfpenny';
	if (/^(?:1|One)\s+Crown$/i.test(trimmed)) return 'Crown';
	return trimmed;
}

/**
 * Ensures a coin/numismatic item title has the year before the face value / denomination:
 * e.g. "Great Britain Half Crown 1944 (GVF)" -> "Great Britain 1944 Half Crown (GVF)"
 * e.g. "Belgium 50 Francs 1987" -> "Belgium 1987 50 Francs"
 * Also normalizes "One Farthing" / "1 Farthing" -> "Farthing", "One Shilling" / "1 Shilling" -> "Shilling",
 * "One Penny" -> "Penny", "Half Penny" -> "Halfpenny", and "One Crown" -> "Crown".
 * Preserves titles that already place the year first or before denomination.
 */
export function formatNumismaticTitle(
	title?: string | null,
	countryNameHint?: string | null
): string {
	if (!title || typeof title !== 'string') return '';
	let trimmed = title.trim();

	// Normalize isolated denomination phrases in titles e.g. "1 Farthing" -> "Farthing"
	trimmed = trimmed
		.replace(/\b(?:1|One)\s+Farthing\b/gi, 'Farthing')
		.replace(/\b(?:1|One)\s+Shilling\b/gi, 'Shilling')
		.replace(/\b(?:1|One)\s+Penny\b/gi, 'Penny')
		.replace(/\bHalf\s+Penny\b/gi, 'Halfpenny')
		.replace(/\b(?:1|One)\s+Crown\b/gi, 'Crown');

	// If starts with year (e.g. "1902 Great Britain..."), already has year first
	if (/^\b(1[0-9]\d\d|20\d\d)\b/.test(trimmed)) {
		return trimmed;
	}

	const match = trimmed.match(/^(.*?)\s+\b(1[0-9]\d\d|20\d\d)\b(\s*(?:\([^)]+\)|[-—].*))?$/);
	if (!match) {
		return trimmed;
	}

	const [, beforeYear, year, suffix = ''] = match;
	const cleanBefore = beforeYear.trim();

	// Check if cleanBefore already has a year in it
	if (/\b(1[0-9]\d\d|20\d\d)\b/.test(cleanBefore)) {
		return trimmed;
	}

	const lower = cleanBefore.toLowerCase();
	let matchedCountry: string | null = null;

	const hint = countryNameHint?.trim();
	if (hint && (lower === hint.toLowerCase() || lower.startsWith(hint.toLowerCase() + ' '))) {
		matchedCountry = cleanBefore.slice(0, hint.length);
	}

	if (!matchedCountry) {
		for (const c of KNOWN_MULTIWORD_COUNTRIES) {
			if (lower === c || lower.startsWith(c + ' ')) {
				matchedCountry = cleanBefore.slice(0, c.length);
				break;
			}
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

/**
 * Format currency amount with appropriate currency symbol.
 */
export function formatCurrency(amount: number | undefined | null, currency: string = 'GBP'): string {
	if (amount === undefined || amount === null || isNaN(amount)) return '';
	const symbols: Record<string, string> = { GBP: '£', USD: '$', EUR: '€' };
	const sym = symbols[currency?.toUpperCase()] || `${currency} `;
	return `${sym}${Number(amount).toFixed(2)}`;
}

