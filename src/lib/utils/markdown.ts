// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

function escapeHtml(text: string): string {
	return text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

export function sanitizeUrl(url: string): string {
	const trimmed = url.trim();
	if (!trimmed) return '#';
	// Reject protocol-relative URLs (e.g. //evil.com) and backslashes
	if (trimmed.startsWith('//') || trimmed.includes('\\')) return '#';
	// Allow safe relative URLs starting with single / or #
	if (trimmed.startsWith('/') || trimmed.startsWith('#')) return trimmed;
	// Allow safe explicit protocols
	const lower = trimmed.toLowerCase();
	if (
		lower.startsWith('http://') ||
		lower.startsWith('https://') ||
		lower.startsWith('mailto:') ||
		lower.startsWith('tel:')
	) {
		return trimmed;
	}
	return '#';
}

function formatInline(text: string): string {
	const escaped = escapeHtml(text);
	return escaped
		.replace(/!\[(.*?)\]\((.*?)\)/g, (_, alt, url) => {
			const safeUrl = sanitizeUrl(url);
			return `<img src="${safeUrl}" alt="${alt}" class="my-2 inline-block rounded-lg border border-stone-200" />`;
		})
		.replace(/\[(.*?)\]\((.*?)\)/g, (_, label, url) => {
			const safeUrl = sanitizeUrl(url);
			return `<a href="${safeUrl}" class="font-medium text-stone-800 underline hover:text-stone-900">${label}</a>`;
		})
		.replace(/\*\*(.+?)\*\*/g, '<strong class="font-medium text-stone-900">$1</strong>')
		.replace(/\*(.+?)\*/g, '<em class="italic text-stone-800">$1</em>')
		.replace(/`(.+?)`/g, '<code class="rounded bg-stone-200 px-1.5 py-0.5 text-sm font-normal">$1</code>');
}

export function renderMarkdown(markdown: string): string {
	if (!markdown) return '';
	const blocks = markdown.trim().split(/\n\s*\n/);
	return blocks
		.map((block) => {
			const trimmed = block.trim();
			if (trimmed === '---' || trimmed === '***') {
				return `<hr class="my-6 border-stone-200/80" />`;
			}
			if (trimmed.startsWith('### ')) {
				return `<h3 class="mt-5 mb-1.5 text-base font-medium text-stone-900">${formatInline(trimmed.slice(4))}</h3>`;
			}
			if (trimmed.startsWith('## ')) {
				return `<h2 class="mt-6 mb-2 text-lg font-medium text-stone-900">${formatInline(trimmed.slice(3))}</h2>`;
			}
			if (trimmed.startsWith('# ')) {
				return `<h1 class="mt-7 mb-3 text-xl font-medium text-stone-900">${formatInline(trimmed.slice(2))}</h1>`;
			}
			if (trimmed.startsWith('> ')) {
				const quoteLines = trimmed.split('\n').map((l) => l.replace(/^>\s?/, ''));
				return `<blockquote class="my-4 rounded-xl border-l-3 border-[#1976D2]/60 bg-stone-50/90 p-4 text-sm font-normal text-stone-700 shadow-2xs">${quoteLines.map(formatInline).join('<br/>')}</blockquote>`;
			}
			if (trimmed.startsWith('![') && trimmed.endsWith(')')) {
				const match = trimmed.match(/^!\[(.*?)\]\((.*?)\)$/);
				if (match) {
					const [alt, modifier] = match[1].split('|');
					const isFloat = modifier?.trim() === 'float' || modifier?.trim() === 'right';
					const floatClass = isFloat
						? 'my-3 sm:float-right sm:ml-6 sm:mb-4'
						: 'my-4 inline-block';
					const safeImgSrc = sanitizeUrl(match[2]);
					return `<figure class="${floatClass} overflow-hidden rounded-xl border border-stone-200/90 bg-[#FAFAFA] p-1.5 shadow-2xs"><img src="${escapeHtml(safeImgSrc)}" alt="${escapeHtml(alt.trim())}" class="h-auto max-w-[200px] rounded-lg object-cover" />${alt.trim() ? `<figcaption class="pt-1.5 text-center text-xs font-normal text-stone-500">${escapeHtml(alt.trim())}</figcaption>` : ''}</figure>`;
				}
			}
			const lines = trimmed.split('\n');
			if (lines.every((l) => /^\d+\.\s/.test(l.trim()))) {
				const items = lines
					.map((l) => `<li class="pl-1.5 leading-relaxed">${formatInline(l.trim().replace(/^\d+\.\s+/, ''))}</li>`)
					.join('');
				return `<ol class="my-4 list-decimal pl-6 space-y-3.5 text-stone-700 font-normal">${items}</ol>`;
			}
			if (lines.every((l) => l.trim().startsWith('- ') || l.trim().startsWith('* '))) {
				const items = lines
					.map((l) => `<li class="ml-4 list-disc">${formatInline(l.trim().slice(2))}</li>`)
					.join('');
				return `<ul class="my-3 space-y-1 text-stone-700 font-normal">${items}</ul>`;
			}
			if (/^\d+\.\s/.test(trimmed)) {
				const num = trimmed.match(/^(\d+)\.\s/)![1];
				const content = trimmed.replace(/^\d+\.\s+/, '');
				return `<div class="my-3 flex gap-3 text-stone-700 font-normal leading-relaxed"><span class="text-stone-400 select-none">${num}.</span><div>${formatInline(content)}</div></div>`;
			}
			return `<p class="my-3 leading-relaxed text-stone-700 font-normal">${lines.map(formatInline).join('<br/>')}</p>`;
		})
		.join('\n');
}
