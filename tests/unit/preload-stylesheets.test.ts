import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Swup from 'swup';
import SwupPreloadPlugin, { type PluginInitOptions } from '../../src/index.js';

const page = (head: string) =>
	`<!doctype html><html><head>${head}</head><body><main id="swup"></main></body></html>`;

const prefetchLinks = () =>
	Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel~="prefetch"]'));

const prefetchedUrls = () => prefetchLinks().map((link) => link.getAttribute('href'));

describe('SwupPreloadPlugin stylesheet prefetching', () => {
	let swup: Swup;

	const createSwup = (options: Partial<PluginInitOptions> = {}) => {
		swup = new Swup({
			plugins: [
				new SwupPreloadPlugin({
					preloadInitialPage: false,
					preloadHoveredLinks: false,
					...options
				})
			]
		});
		return swup;
	};

	beforeEach(() => {
		document.head.innerHTML = '';
		document.body.innerHTML = '<main id="swup"></main>';
		window.history.replaceState(null, '', '/page-1.html');
	});

	afterEach(async () => {
		await swup.destroy();
		document.head.innerHTML = '';
	});

	it('prefetches the stylesheets of preloaded pages', async () => {
		createSwup();
		vi.spyOn(swup, 'fetchPage').mockResolvedValue({
			url: '/pages/page-2.html',
			html: page(`
				<link rel="stylesheet" href="assets/page-2.css" />
				<link rel="stylesheet" href="/assets/shared.css" />
				<link rel="preload" as="style" href="/assets/preloaded.css" />
			`)
		});

		await swup.preload!('/pages/page-2.html');

		const origin = window.location.origin;
		expect(prefetchedUrls()).toEqual([
			`${origin}/pages/assets/page-2.css`,
			`${origin}/assets/shared.css`
		]);
	});

	it('skips stylesheets that are already prefetched', async () => {
		document.head.innerHTML = '<link rel="prefetch" href="/assets/existing.css" />';
		createSwup();
		vi.spyOn(swup, 'fetchPage')
			.mockResolvedValueOnce({
				url: '/page-2.html',
				html: page(`
					<link rel="stylesheet" href="/assets/style.css" />
					<link rel="stylesheet" href="/assets/existing.css" />
				`)
			})
			.mockResolvedValueOnce({
				url: '/page-3.html',
				html: page(`
					<link rel="stylesheet" href="/assets/style.css" />
					<link rel="stylesheet" href="/assets/other.css" />
				`)
			});

		await swup.preload!('/page-2.html');
		await swup.preload!('/page-3.html');

		const origin = window.location.origin;
		expect(prefetchedUrls()).toEqual([
			'/assets/existing.css',
			`${origin}/assets/style.css`,
			`${origin}/assets/other.css`
		]);
	});

	it('can be disabled with the preloadStylesheets option', async () => {
		createSwup({ preloadStylesheets: false });
		vi.spyOn(swup, 'fetchPage').mockResolvedValue({
			url: '/page-2.html',
			html: page('<link rel="stylesheet" href="/assets/style.css" />')
		});

		await swup.preload!('/page-2.html');

		expect(prefetchedUrls()).toEqual([]);
	});

	it('only prefetches stylesheets after a successful preload', async () => {
		createSwup();
		vi.spyOn(swup, 'fetchPage')
			.mockRejectedValueOnce(new Error('Request failed'))
			.mockResolvedValueOnce({
				url: '/page-2.html',
				html: page('<link rel="stylesheet" href="/assets/style.css" />')
			});

		await expect(swup.preload!('/page-2.html')).resolves.toBeUndefined();
		expect(prefetchedUrls()).toEqual([]);

		await swup.preload!('/page-2.html');
		expect(prefetchedUrls()).toEqual([`${window.location.origin}/assets/style.css`]);
	});
});
