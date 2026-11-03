/**
 * Converts a string into a URL-friendly slug.
 */
export function slugify(text: string): string {
	if (!text) return '';
	return text
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '') // remove diacritics
		.toLowerCase()
		.replace(/£/g, '-pound-')
		.replace(/[$€]/g, ' ')
		.replace(/[^a-z0-9]+/g, '-') // replace non-alphanumeric with hyphens
		.replace(/-+/g, '-') // collapse consecutive hyphens
		.replace(/^-+|-+$/g, ''); // trim leading and trailing hyphens
}
