// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from 'vitest';
import {
	compareNumismaticSections,
	formatNumismaticTitle,
	getDisplayFaceValue,
	getSectionGroupKey,
	groupSectionsByType
} from './numismatics';

describe('formatNumismaticTitle', () => {
	it('reorders year before face value for standard coin titles', () => {
		expect(formatNumismaticTitle('Great Britain Half Crown 1944 (GVF)')).toBe(
			'Great Britain 1944 Half Crown (GVF)'
		);
		expect(formatNumismaticTitle('Bahrain 5 Fils 1965')).toBe('Bahrain 1965 5 Fils');
		expect(formatNumismaticTitle('Chile 10 Peso 1982')).toBe('Chile 1982 10 Peso');
		expect(formatNumismaticTitle('Indonesia 25 Rupiah 1994')).toBe('Indonesia 1994 25 Rupiah');
		expect(formatNumismaticTitle('Sweden 50 Ore 1970')).toBe('Sweden 1970 50 Ore');
		expect(formatNumismaticTitle('South Africa 50 Cents 1987')).toBe('South Africa 1987 50 Cents');
		expect(formatNumismaticTitle('Germany 1 Pfennig 1991')).toBe('Germany 1991 1 Pfennig');
		expect(formatNumismaticTitle('Argentina 1 Peso 1960')).toBe('Argentina 1960 1 Peso');
		expect(formatNumismaticTitle('Isle of Man 1 Crown 1979 (Unc)')).toBe(
			'Isle of Man 1979 Crown (Unc)'
		);
		expect(formatNumismaticTitle('Belgium 50 Francs 1987')).toBe('Belgium 1987 50 Francs');
		expect(formatNumismaticTitle('British Caribbean Terr 25 Cents 1955')).toBe(
			'British Caribbean Terr 1955 25 Cents'
		);
		expect(formatNumismaticTitle('Malaya & British Borneo 10 Cents 1961')).toBe(
			'Malaya & British Borneo 1961 10 Cents'
		);
		expect(formatNumismaticTitle('St. Helena & Ascension 1 Pound 1984')).toBe(
			'St. Helena & Ascension 1984 1 Pound'
		);
		expect(formatNumismaticTitle('Custom Territory 50 Francs 1987', 'Custom Territory')).toBe(
			'Custom Territory 1987 50 Francs'
		);
		expect(formatNumismaticTitle('Great Britain 1 Farthing 1948')).toBe(
			'Great Britain 1948 Farthing'
		);
		expect(formatNumismaticTitle('Great Britain 1948 1 Farthing')).toBe(
			'Great Britain 1948 Farthing'
		);
		expect(formatNumismaticTitle('Great Britain One Shilling 1953')).toBe(
			'Great Britain 1953 Shilling'
		);
		expect(formatNumismaticTitle('Great Britain 1953 1 Shilling')).toBe(
			'Great Britain 1953 Shilling'
		);
		expect(formatNumismaticTitle('Jersey One Penny 1971 (UNC)')).toBe(
			'Jersey 1971 Penny (UNC)'
		);
		expect(formatNumismaticTitle('Jersey 1971 One Penny (UNC)')).toBe(
			'Jersey 1971 Penny (UNC)'
		);
	});

	it('preserves titles that already start with year or have year before face value', () => {
		expect(
			formatNumismaticTitle('1902 Great Britain Edward VII Gold Sovereign - Matte Proof')
		).toBe('1902 Great Britain Edward VII Gold Sovereign - Matte Proof');
		expect(
			formatNumismaticTitle('1887 Great Britain Queen Victoria Jubilee Head Silver Crown')
		).toBe('1887 Great Britain Queen Victoria Jubilee Head Silver Crown');
		expect(formatNumismaticTitle('Great Britain 1944 Half Crown')).toBe(
			'Great Britain 1944 Half Crown'
		);
	});

	it('handles empty or malformed strings gracefully', () => {
		expect(formatNumismaticTitle('')).toBe('');
		expect(formatNumismaticTitle(null)).toBe('');
		expect(formatNumismaticTitle(undefined)).toBe('');
		expect(formatNumismaticTitle('Just A Coin')).toBe('Just A Coin');
	});
});

describe('getDisplayFaceValue', () => {
	it('normalizes One Farthing, One Shilling, and One Penny to Farthing, Shilling, and Penny', () => {
		expect(
			getDisplayFaceValue({ countryName: 'Great Britain', faceValue: '1 Farthing', faceValueInscription: 'One Farthing' })
		).toBe('Farthing');
		expect(
			getDisplayFaceValue({ countryName: 'Great Britain', faceValue: '1/-', faceValueInscription: 'One Shilling' })
		).toBe('Shilling');
		expect(
			getDisplayFaceValue({ countryName: 'Great Britain', faceValue: '1d', faceValueInscription: 'One Penny' })
		).toBe('Penny');
		expect(
			getDisplayFaceValue({ countryName: 'Great Britain', faceValue: '½d', faceValueInscription: 'Half Penny' })
		).toBe('Halfpenny');
	});
});

describe('numismatic sections sorting and grouping', () => {
	it('sorts monarch eras chronologically before sets and bulk lots', () => {
		const sections = ['Bulk Lots', 'Elizabeth II', 'Victoria', 'Proof & Mint Sets', 'George III'];
		const sorted = [...sections].sort(compareNumismaticSections);
		expect(sorted).toEqual(['George III', 'Victoria', 'Elizabeth II', 'Proof & Mint Sets', 'Bulk Lots']);
	});

	it('classifies and groups sections by type', () => {
		expect(getSectionGroupKey('Victoria')).toBe('monarchs');
		expect(getSectionGroupKey('Proof & Mint Sets')).toBe('sets');
		expect(getSectionGroupKey('Bulk Lots & Accumulations')).toBe('bulk');
		expect(getSectionGroupKey('Miscellaneous')).toBe('other');

		const grouped = groupSectionsByType([
			{ name: 'Bulk Lots' },
			{ name: 'Victoria' },
			{ name: 'Proof Sets' },
			{ name: 'Custom' }
		]);
		expect(grouped.map((g) => g.key)).toEqual(['monarchs', 'sets', 'bulk', 'other']);
	});
});
