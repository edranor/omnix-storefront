/**
 * Chronological ranking of British and Commonwealth monarchs and historical eras.
 * Lower numbers appear earlier in historical sequence.
 */
export const MONARCH_ERA_CHRONOLOGY: Record<string, number> = {
	// Ancient & Classical
	ancient: 10,
	celtic: 20,
	roman: 30,
	byzantine: 40,

	// Medieval
	'anglo-saxon': 50,
	norman: 60,
	plantagenet: 70,
	lancaster: 80,
	york: 90,

	// Early Modern (Tudor & Stuart)
	tudor: 100,
	'henry vii': 105,
	'henry viii': 110,
	'edward vi': 115,
	mary: 120,
	'elizabeth i': 125,
	stuart: 130,
	'james i': 135,
	'charles i': 140,
	commonwealth: 145,
	'charles ii': 150,
	'james ii': 155,
	'william & mary': 160,
	'william iii': 165,
	anne: 170,

	// Georgian / Hanoverian
	'george i': 200,
	'george ii': 210,
	'george iii': 220,
	'george iv': 230,
	'william iv': 240,

	// Victorian & 20th Century
	'pre-decimal': 290,
	victoria: 300,
	'edward vii': 310,
	'george v': 320,
	'edward viii': 330,
	'george vi': 340,
	'elizabeth ii': 350,
	decimal: 360,
	'charles iii': 370,

	// Non-temporal & collectible formats (grouped at the end)
	'commemorative': 910,
	'proof & mint sets': 920,
	'proof sets': 920,
	'mint sets': 920,
	'tokens': 930,
	'medallions': 940,
	'errors & varieties': 950,
	'bulk lots & accumulations': 960,
	'bulk lots': 960
};

/**
 * Sorts numismatic sections first by temporal/monarch era,
 * then by date ranges if present, then format types, then alphabetically.
 */
export function compareNumismaticSections(a: string, b: string): number {
	const aClean = a.trim();
	const bClean = b.trim();
	const aLower = aClean.toLowerCase();
	const bLower = bClean.toLowerCase();

	const rankA = MONARCH_ERA_CHRONOLOGY[aLower];
	const rankB = MONARCH_ERA_CHRONOLOGY[bLower];

	if (rankA !== undefined && rankB !== undefined) {
		return rankA - rankB;
	}
	if (rankA !== undefined) return -1;
	if (rankB !== undefined) return 1;

	// Check if both start with or contain 4-digit years (e.g. "1837-1901" or "1970-1982")
	const yearMatchA = aClean.match(/\b(1[789]\d\d|20\d\d)\b/);
	const yearMatchB = bClean.match(/\b(1[789]\d\d|20\d\d)\b/);
	if (yearMatchA && yearMatchB) {
		const yA = parseInt(yearMatchA[1], 10);
		const yB = parseInt(yearMatchB[1], 10);
		if (yA !== yB) return yA - yB;
	}

	return aClean.localeCompare(bClean);
}

export type SectionGroupKey = 'monarchs' | 'sets' | 'bulk' | 'other';

export interface SectionGroup<T = { name: string; count?: number }> {
	key: SectionGroupKey;
	label: string;
	items: T[];
}

export const SECTION_GROUP_ORDER: SectionGroupKey[] = ['monarchs', 'sets', 'bulk', 'other'];

export const SECTION_GROUP_LABELS: Record<SectionGroupKey, string> = {
	monarchs: 'Reigns & Eras',
	sets: 'Proof & Mint Sets',
	bulk: 'Bulk Lots & Accumulations',
	other: 'Other Sections'
};

/**
 * Determines the logical section group category (monarch reign/era, sets/formats, bulk lots, or other).
 */
export function getSectionGroupKey(sectionName: string): SectionGroupKey {
	const clean = sectionName.trim().toLowerCase();
	const rank = MONARCH_ERA_CHRONOLOGY[clean];

	if (rank !== undefined) {
		if (rank >= 960) return 'bulk';
		if (rank >= 900) return 'sets';
		return 'monarchs';
	}

	// Keywords check
	if (clean.includes('bulk') || clean.includes('accumulation') || clean.includes('lot')) {
		return 'bulk';
	}
	if (
		clean.includes('proof') ||
		clean.includes('mint set') ||
		clean.includes('specimen') ||
		clean.includes('commemorative') ||
		clean.includes('token') ||
		clean.includes('medallion')
	) {
		return 'sets';
	}
	if (/\b(1[789]\d\d|20\d\d)\b/.test(clean)) {
		return 'monarchs';
	}

	return 'other';
}

/**
 * Partitions a list of sections into chronological/thematic groups.
 */
export function groupSectionsByType<T extends { name: string }>(sections: T[]): SectionGroup<T>[] {
	const groups: Record<SectionGroupKey, T[]> = {
		monarchs: [],
		sets: [],
		bulk: [],
		other: []
	};

	for (const sec of sections) {
		const key = getSectionGroupKey(sec.name);
		groups[key].push(sec);
	}

	const result: SectionGroup<T>[] = [];
	for (const key of SECTION_GROUP_ORDER) {
		if (groups[key].length > 0) {
			result.push({
				key,
				label: SECTION_GROUP_LABELS[key],
				items: groups[key]
			});
		}
	}

	return result;
}
