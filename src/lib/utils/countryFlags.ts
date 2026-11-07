/**
 * Resolves ISO 3166-1 alpha-2 country codes, flag image URLs, and emoji flags
 * for both modern countries and historical numismatic / philatelic territories.
 */

const HISTORICAL_AND_ALIAS_MAP: Record<string, string> = {
	'great britain': 'gb',
	'united kingdom': 'gb',
	uk: 'gb',
	britain: 'gb',
	england: 'gb',
	scotland: 'gb',
	wales: 'gb',
	'isle of man': 'im',
	guernsey: 'gg',
	jersey: 'je',
	gibraltar: 'gi',
	'falkland islands': 'fk',
	bermuda: 'bm',
	'cayman islands': 'ky',
	'st. helena & ascension': 'sh',
	'st helena & ascension': 'sh',
	'st. helena': 'sh',
	'saint helena': 'sh',
	'british caribbean terr': 'vg',
	'british caribbean territories': 'vg',
	'east caribbean states': 'ag',
	'british west africa': 'ng',
	'east africa': 'ke',
	'rhodesia & nyasaland': 'zw',
	rhodesia: 'zw',
	'southern rhodesia': 'zw',
	'northern rhodesia': 'zm',
	nyasaland: 'mw',
	ceylon: 'lk',
	'malaya & british borneo': 'my',
	malaya: 'my',
	'straits settlements': 'sg',
	'british north borneo': 'my',
	sarawak: 'my',
	'india states': 'in',
	'indian states': 'in',
	'british india': 'in',
	'south arabia': 'ye',
	aden: 'ye',
	palestine: 'ps',
	'china peoples rep': 'cn',
	"china people's republic": 'cn',
	'peoples republic of china': 'cn',
	china: 'cn',
	'hong kong': 'hk',
	macao: 'mo',
	macau: 'mo',
	taiwan: 'tw',
	'republic of china': 'tw',
	'czech republic': 'cz',
	'czechia': 'cz',
	'czech socialist republic': 'cz',
	'czech slovak fed rep': 'cz',
	czechoslovakia: 'cz',
	'east germany': 'de',
	'west germany': 'de',
	'german democratic republic': 'de',
	germany: 'de',
	yugoslavia: 'rs',
	serbia: 'rs',
	russia: 'ru',
	'soviet union': 'ru',
	ussr: 'ru',
	'iran (persia)': 'ir',
	iran: 'ir',
	persia: 'ir',
	'south korea': 'kr',
	'korea, south': 'kr',
	'north korea': 'kp',
	'united states': 'us',
	'united states of america': 'us',
	usa: 'us',
	'united arab emirates': 'ae',
	uae: 'ae',
	'trinidad & tobago': 'tt',
	'trinidad and tobago': 'tt',
	'cook island': 'ck',
	'cook islands': 'ck',
	swaziland: 'sz',
	eswatini: 'sz',
	turkey: 'tr',
	'türkiye': 'tr',
	turkiye: 'tr',
	burma: 'mm',
	myanmar: 'mm',
	zaire: 'cd',
	'democratic republic of the congo': 'cd',
	'congo': 'cg',
	'ivory coast': 'ci',
	"cote d'ivoire": 'ci',
	"côte d'ivoire": 'ci',
	'vatican city': 'va',
	vatican: 'va',
	'bosnia & herzegovina': 'ba',
	'bosnia and herzegovina': 'ba',
	macedonia: 'mk',
	'north macedonia': 'mk',
	'cape verde': 'cv',
	'cabo verde': 'cv',
	'east timor': 'tl',
	'timor-leste': 'tl',
	'netherlands antilles': 'cw',
	curacao: 'cw',
	'curaçao': 'cw'
};

// Precompute standard ISO 3166-1 alpha-2 English display names via Intl.DisplayNames
const ISO_NAME_TO_CODE: Record<string, string> = { ...HISTORICAL_AND_ALIAS_MAP };
const VALID_ISO2_CODES = new Set<string>();

try {
	const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
	const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
	for (let i = 0; i < alphabet.length; i++) {
		for (let j = 0; j < alphabet.length; j++) {
			const code = alphabet[i] + alphabet[j];
			const name = regionNames.of(code);
			if (name && name !== code && !/^[A-Z]{2}$/.test(name)) {
				const lowerCode = code.toLowerCase();
				VALID_ISO2_CODES.add(lowerCode);
				const normalizedName = name.toLowerCase().trim();
				if (!ISO_NAME_TO_CODE[normalizedName]) {
					ISO_NAME_TO_CODE[normalizedName] = lowerCode;
				}
				// Also index '&' vs 'and' variations
				if (normalizedName.includes(' and ')) {
					const ampVariant = normalizedName.replace(/\band\b/g, '&');
					if (!ISO_NAME_TO_CODE[ampVariant]) {
						ISO_NAME_TO_CODE[ampVariant] = lowerCode;
					}
				}
				if (normalizedName.includes(' & ')) {
					const andVariant = normalizedName.replace(/&/g, 'and');
					if (!ISO_NAME_TO_CODE[andVariant]) {
						ISO_NAME_TO_CODE[andVariant] = lowerCode;
					}
				}
			}
		}
	}
} catch {
	// Fallback if Intl.DisplayNames is unavailable
}

/**
 * Resolves a 2-letter lowercase ISO country code (e.g. 'gb', 'fr', 'de') from a country name or code.
 * Returns null if unknown (e.g. "Unknown Country").
 */
export function resolveCountryIso2(countryNameOrCode?: string | null, explicitCode?: string | null): string | null {
	if (explicitCode) {
		const cleanCode = explicitCode.trim().toLowerCase();
		if (cleanCode.length === 2 && (VALID_ISO2_CODES.has(cleanCode) || /^[a-z]{2}$/.test(cleanCode))) {
			if (cleanCode === 'uk') return 'gb';
			return cleanCode;
		}
		if (ISO_NAME_TO_CODE[cleanCode]) {
			return ISO_NAME_TO_CODE[cleanCode];
		}
	}

	if (!countryNameOrCode) return null;
	const clean = countryNameOrCode.trim().toLowerCase();
	if (!clean || clean === 'unknown country' || clean === 'other' || clean === 'unknown') {
		return null;
	}

	if (ISO_NAME_TO_CODE[clean]) {
		return ISO_NAME_TO_CODE[clean];
	}

	if (clean.length === 2 && VALID_ISO2_CODES.has(clean)) {
		return clean;
	}

	// Strip parenthetical suffixes, e.g. "Iran (Persia)" -> "iran"
	const withoutParens = clean.replace(/\s*\([^)]*\)\s*/g, '').trim();
	if (withoutParens && ISO_NAME_TO_CODE[withoutParens]) {
		return ISO_NAME_TO_CODE[withoutParens];
	}

	return null;
}

/**
 * Converts a 2-letter ISO code into a regional indicator flag emoji (e.g. 'gb' -> '🇬🇧').
 */
export function iso2ToFlagEmoji(iso2?: string | null): string {
	if (!iso2 || iso2.length !== 2) return '🌐';
	const upper = iso2.toUpperCase();
	const first = upper.charCodeAt(0) - 65 + 0x1f1e6;
	const second = upper.charCodeAt(1) - 65 + 0x1f1e6;
	return String.fromCodePoint(first, second);
}

/**
 * Returns the flag image URL (28x21 / w40 PNG from FlagCDN) for a given country name or ISO code.
 */
export function getCountryFlagUrl(countryNameOrCode?: string | null, explicitCode?: string | null): string | null {
	const iso2 = resolveCountryIso2(countryNameOrCode, explicitCode);
	if (!iso2) return null;
	return `https://flagcdn.com/w40/${iso2}.png`;
}
