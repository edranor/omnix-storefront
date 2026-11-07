import { describe, it, expect } from 'vitest';
import { formatNumismaticTitle } from './numismatics';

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
			'Isle of Man 1979 1 Crown (Unc)'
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
