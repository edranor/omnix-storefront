// Copyright (C) 2026 Robert Scott
// SPDX-License-Identifier: AGPL-3.0-or-later

import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	server: {
		watch: {
			ignored: ['**/data/**', '**/*.db*']
		}
	},
	plugins: [
		tailwindcss(),
		sveltekit({
			adapter: adapter(),
			alias: {
				$lib: 'src/lib'
			},
			csp: {
				mode: 'auto',
				directives: {
					'default-src': ['self'],
					'script-src': [
						'self',
						'https://challenges.cloudflare.com',
						'https://js.stripe.com',
						'https://www.paypal.com',
						'https://*.paypal.com',
						'https://*.paypalobjects.com'
					],
					'style-src': ['self', 'unsafe-inline', 'https://fonts.googleapis.com'],
					'font-src': ['self', 'https://fonts.gstatic.com', 'data:'],
					'img-src': [
						'self',
						'data:',
						'blob:',
						'https://flagcdn.com',
						'https://*.stripe.com',
						'https://*.paypal.com',
						'https://*.paypalobjects.com'
					],
					'connect-src': [
						'self',
						'https://api.stripe.com',
						'https://www.paypal.com',
						'https://*.paypal.com',
						'https://*.paypalobjects.com'
					],
					'frame-src': [
						'self',
						'https://js.stripe.com',
						'https://hooks.stripe.com',
						'https://www.paypal.com',
						'https://*.paypal.com',
						'https://*.paypalobjects.com'
					],
					'frame-ancestors': ['self'],
					'object-src': ['none'],
					'base-uri': ['self'],
					'form-action': ['self', 'https://*.paypal.com']
				}
			}
		})
	]
});
