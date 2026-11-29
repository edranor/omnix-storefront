// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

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
	'curaçao': 'cw',
	// Additional common numismatic & philatelic historical territories
	newfoundland: 'ca',
	'new brunswick': 'ca',
	'nova scotia': 'ca',
	'prince edward island': 'ca',
	'lower canada': 'ca',
	'upper canada': 'ca',
	'french indochina': 'vn',
	'french indo-china': 'vn',
	'indo-china': 'vn',
	'south vietnam': 'vn',
	'north vietnam': 'vn',
	'viet nam': 'vn',
	'belgian congo': 'cd',
	'congo free state': 'cd',
	katanga: 'cd',
	'ruanda-urundi': 'rw',
	'french west africa': 'sn',
	'french equatorial africa': 'cg',
	'french somaliland': 'dj',
	'afars and issas': 'dj',
	'french oceania': 'pf',
	'german east africa': 'tz',
	'german new guinea': 'pg',
	'german south west africa': 'na',
	'south west africa': 'na',
	tanganyika: 'tz',
	zanzibar: 'tz',
	'bohemia and moravia': 'cz',
	'bohemia & moravia': 'cz',
	'austria-hungary': 'at',
	'austro-hungarian empire': 'at',
	'ottoman empire': 'tr',
	'russian empire': 'ru',
	'prussia': 'de',
	'bavaria': 'de',
	'saxony': 'de',
	'wurttemberg': 'de',
	'württemberg': 'de',
	'baden': 'de',
	'weimar republic': 'de',
	'third reich': 'de',
	'german states': 'de',
	'italian states': 'it',
	'papal states': 'va',
	'sardinia': 'it',
	'two sicilies': 'it',
	'tuscany': 'it',
	'italian somaliland': 'so',
	'italian east africa': 'et',
	'british honduras': 'bz',
	'british guiana': 'gy',
	'dutch guiana': 'sr',
	'netherlands east indies': 'id',
	'dutch east indies': 'id',
	'netherlands new guinea': 'id',
	'portuguese india': 'in',
	'french india': 'in',
	'portuguese guinea': 'gw',
	'spanish sahara': 'eh',
	'gold coast': 'gh',
	dahomey: 'bj',
	'upper volta': 'bf',
	'new hebrides': 'vu',
	'gilbert and ellice islands': 'ki',
	'gilbert & ellice islands': 'ki',
	'british solomon islands': 'sb',
	'leeward islands': 'kn',
	'windward islands': 'lc',
	'british virgin islands': 'vg',
	'us virgin islands': 'vi',
	'u.s. virgin islands': 'vi',
	'canal zone': 'pa',
	'ryukyu islands': 'jp',
	'danish west indies': 'vi',
	'anglo-egyptian sudan': 'sd',
	'muscat and oman': 'om',
	'muscat & oman': 'om',
	'trucial states': 'ae',
	'hejaz': 'sa',
	'tibet': 'cn',
	'manchukuo': 'cn',
	'kiautschou': 'cn',
	'siam': 'th',
	'kampuchea': 'kh',
	'khmer republic': 'kh',
	'western samoa': 'ws',
	'basutoland': 'ls',
	'bechuanaland': 'bw',
	'transjordan': 'jo',
	'danzig': 'pl',
	'saar': 'de',
	'saarland': 'de',
	'memel': 'lt',
	'fiume': 'hr',
	'trieste': 'it',
	'ionian islands': 'gr',
	'crete': 'gr',
	'acores': 'pt',
	'azores': 'pt',
	'madeira': 'pt',
	'st. pierre & miquelon': 'pm',
	'st pierre & miquelon': 'pm',
	'saint pierre and miquelon': 'pm',
	'st. kitts & nevis': 'kn',
	'st kitts & nevis': 'kn',
	'st. lucia': 'lc',
	'st lucia': 'lc',
	'st. vincent': 'vc',
	'st vincent': 'vc',
	'turks & caicos islands': 'tc',
	'turks and caicos islands': 'tc',
	'turks & caicos': 'tc',
	'tristan da cunha': 'sh',
	'ascension island': 'sh',
	'ascension': 'sh',
	'british antarctic territory': 'aq',
	'south georgia': 'gs'
};

// Exact allowlist of 2-letter codes guaranteed to exist on FlagCDN (https://flagcdn.com/en/codes.json)
const FLAGCDN_SUPPORTED_ISO2 = new Set([
	'ad', 'ae', 'af', 'ag', 'ai', 'al', 'am', 'ao', 'aq', 'ar', 'as', 'at', 'au', 'aw', 'ax', 'az',
	'ba', 'bb', 'bd', 'be', 'bf', 'bg', 'bh', 'bi', 'bj', 'bl', 'bm', 'bn', 'bo', 'bq', 'br', 'bs',
	'bt', 'bv', 'bw', 'by', 'bz', 'ca', 'cc', 'cd', 'cf', 'cg', 'ch', 'ci', 'ck', 'cl', 'cm', 'cn',
	'co', 'cr', 'cu', 'cv', 'cw', 'cx', 'cy', 'cz', 'de', 'dj', 'dk', 'dm', 'do', 'dz', 'ec', 'ee',
	'eg', 'eh', 'er', 'es', 'et', 'eu', 'fi', 'fj', 'fk', 'fm', 'fo', 'fr', 'ga', 'gb', 'gd', 'ge',
	'gf', 'gg', 'gh', 'gi', 'gl', 'gm', 'gn', 'gp', 'gq', 'gr', 'gs', 'gt', 'gu', 'gw', 'gy', 'hk',
	'hm', 'hn', 'hr', 'ht', 'hu', 'id', 'ie', 'il', 'im', 'in', 'io', 'iq', 'ir', 'is', 'it', 'je',
	'jm', 'jo', 'jp', 'ke', 'kg', 'kh', 'ki', 'km', 'kn', 'kp', 'kr', 'kw', 'ky', 'kz', 'la', 'lb',
	'lc', 'li', 'lk', 'lr', 'ls', 'lt', 'lu', 'lv', 'ly', 'ma', 'mc', 'md', 'me', 'mf', 'mg', 'mh',
	'mk', 'ml', 'mm', 'mn', 'mo', 'mp', 'mq', 'mr', 'ms', 'mt', 'mu', 'mv', 'mw', 'mx', 'my', 'mz',
	'na', 'nc', 'ne', 'nf', 'ng', 'ni', 'nl', 'no', 'np', 'nr', 'nu', 'nz', 'om', 'pa', 'pe', 'pf',
	'pg', 'ph', 'pk', 'pl', 'pm', 'pn', 'pr', 'ps', 'pt', 'pw', 'py', 'qa', 're', 'ro', 'rs', 'ru',
	'rw', 'sa', 'sb', 'sc', 'sd', 'se', 'sg', 'sh', 'si', 'sj', 'sk', 'sl', 'sm', 'sn', 'so', 'sr',
	'ss', 'st', 'sv', 'sx', 'sy', 'sz', 'tc', 'td', 'tf', 'tg', 'th', 'tj', 'tk', 'tl', 'tm', 'tn',
	'to', 'tr', 'tt', 'tv', 'tw', 'tz', 'ua', 'ug', 'um', 'un', 'us', 'uy', 'uz', 'va', 'vc', 've',
	'vg', 'vi', 'vn', 'vu', 'wf', 'ws', 'xk', 'ye', 'yt', 'za', 'zm', 'zw'
]);

const DEPRECATED_CODE_TO_MODERN_ISO2: Record<string, string> = {
	ac: 'sh', // Ascension Island -> Saint Helena, Ascension and Tristan da Cunha
	an: 'cw', // Netherlands Antilles -> Curaçao
	bu: 'mm', // Burma -> Myanmar
	cs: 'rs', // Serbia and Montenegro / Czechoslovakia -> Serbia
	dd: 'de', // East Germany (German Democratic Republic) -> Germany
	dy: 'bj', // Dahomey -> Benin
	ea: 'es', // Ceuta & Melilla -> Spain
	fx: 'fr', // Metropolitan France -> France
	hv: 'bf', // Upper Volta -> Burkina Faso
	ic: 'es', // Canary Islands -> Spain
	nh: 'vu', // New Hebrides -> Vanuatu
	rh: 'zw', // Southern Rhodesia -> Zimbabwe
	su: 'ru', // USSR -> Russia
	ta: 'sh', // Tristan da Cunha -> Saint Helena, Ascension and Tristan da Cunha
	tp: 'tl', // East Timor -> Timor-Leste
	uk: 'gb', // United Kingdom -> Great Britain
	vd: 'vn', // North Vietnam -> Vietnam
	xe: 'ke', // East Africa -> Kenya
	xw: 'ng', // British West Africa -> Nigeria
	yd: 'ye', // South Yemen -> Yemen
	yu: 'rs', // Yugoslavia -> Serbia
	zr: 'cd' // Zaire -> Democratic Republic of the Congo
};

// Precompute standard ISO 3166-1 alpha-2 English display names via Intl.DisplayNames
const ISO_NAME_TO_CODE: Record<string, string> = { ...HISTORICAL_AND_ALIAS_MAP };

try {
	const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
	for (const lowerCode of FLAGCDN_SUPPORTED_ISO2) {
		const code = lowerCode.toUpperCase();
		const name = regionNames.of(code);
		if (name && name !== code && !/^[A-Z]{2}$/.test(name)) {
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
} catch {
	// Fallback if Intl.DisplayNames is unavailable
}

/**
 * Resolves a 2-letter lowercase ISO country code (e.g. 'gb', 'fr', 'de') from a country name or code.
 * Only returns a code if it is verified to exist on FlagCDN; otherwise returns null.
 */
export function resolveCountryIso2(countryNameOrCode?: string | null, explicitCode?: string | null): string | null {
	if (countryNameOrCode) {
		const clean = countryNameOrCode.trim().toLowerCase();
		if (clean === 'unknown country' || clean === 'other' || clean === 'unknown') {
			return null;
		}
		if (ISO_NAME_TO_CODE[clean] && FLAGCDN_SUPPORTED_ISO2.has(ISO_NAME_TO_CODE[clean])) {
			return ISO_NAME_TO_CODE[clean];
		}
		// Strip parenthetical suffixes, e.g. "Iran (Persia)" -> "iran"
		const withoutParens = clean.replace(/\s*\([^)]*\)\s*/g, '').trim();
		if (withoutParens && ISO_NAME_TO_CODE[withoutParens] && FLAGCDN_SUPPORTED_ISO2.has(ISO_NAME_TO_CODE[withoutParens])) {
			return ISO_NAME_TO_CODE[withoutParens];
		}
		if (clean.length === 2) {
			if (DEPRECATED_CODE_TO_MODERN_ISO2[clean]) {
				return DEPRECATED_CODE_TO_MODERN_ISO2[clean];
			}
			if (FLAGCDN_SUPPORTED_ISO2.has(clean)) {
				return clean;
			}
		}
	}

	if (explicitCode) {
		const cleanCode = explicitCode.trim().toLowerCase();
		if (cleanCode.length === 2) {
			if (DEPRECATED_CODE_TO_MODERN_ISO2[cleanCode]) {
				return DEPRECATED_CODE_TO_MODERN_ISO2[cleanCode];
			}
			if (FLAGCDN_SUPPORTED_ISO2.has(cleanCode)) {
				return cleanCode;
			}
		}
		if (ISO_NAME_TO_CODE[cleanCode] && FLAGCDN_SUPPORTED_ISO2.has(ISO_NAME_TO_CODE[cleanCode])) {
			return ISO_NAME_TO_CODE[cleanCode];
		}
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
