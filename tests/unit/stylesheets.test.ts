import { beforeEach, describe, expect, it } from 'vitest';
import { getStylesheets, prefetchStylesheets } from '../../src/stylesheets.js';

const pageUrl = 'http://localhost/pages/page.html';

const page = (head: string, body = '') =>
	`<!doctype html><html><head>${head}</head><body>${body}</body></html>`;

const getUrls = (head: string, url = pageUrl) =>
	getStylesheets(page(head), url).map((sheet) => sheet.url);

const prefetchLinks = () =>
	Array.from(document.head.querySelectorAll<HTMLLinkElement>('link[rel~="prefetch"]'));

beforeEach(() => {
	document.head.innerHTML = '';
	document.body.innerHTML = '';
});

describe('getStylesheets', () => {
	it('extracts stylesheets from the head and resolves relative URLs', () => {
		expect(
			getUrls(`
				<link rel="stylesheet" href="styles/site.css" />
				<link rel="stylesheet" href="/global.css?v=2" />
				<link rel="stylesheet" href="//cdn.example.com/font.css" />
				<link rel="stylesheet" href="https://cdn.example.com/theme.css" />
			`)
		).toEqual([
			'http://localhost/pages/styles/site.css',
			'http://localhost/global.css?v=2',
			'http://cdn.example.com/font.css',
			'https://cdn.example.com/theme.css'
		]);
	});

	it('ignores links that are not stylesheets', () => {
		expect(
			getUrls(`
				<link rel="preload" as="style" href="/preload.css" />
				<link rel="icon" href="/favicon.ico" />
				<link rel="prefetch" href="/prefetched.css" />
				<link rel="modulepreload" href="/module.js" />
				<link rel="stylesheet" />
				<link href="/missing-rel.css" />
				<style>@import '/imported.css';</style>
				<script src="/app.js"></script>
			`)
		).toEqual([]);
	});

	it('only reads stylesheets from the head', () => {
		expect(getUrls('', '<link rel="stylesheet" href="/in-body.css" />')).toEqual([]);
	});

	it('recognizes case-insensitive rel token lists', () => {
		expect(
			getUrls(`
				<link rel="STYLESHEET" href="/upper.css" />
				<link rel="alternate stylesheet" href="/alternate.css" />
				<link rel="preload stylesheet" href="/combined.css" />
			`)
		).toEqual([
			'http://localhost/upper.css',
			'http://localhost/alternate.css',
			'http://localhost/combined.css'
		]);
	});

	it('deduplicates stylesheets within a page', () => {
		expect(
			getUrls(`
				<link rel="stylesheet" href="/style.css" crossorigin="anonymous" />
				<link rel="stylesheet" href="/style.css#duplicate" />
				<link rel="stylesheet" href="http://localhost/style.css" />
				<link rel="stylesheet" href="/style.css?v=2" />
			`)
		).toEqual(['http://localhost/style.css', 'http://localhost/style.css?v=2']);
	});

	it('resolves relative URLs against a base element', () => {
		expect(
			getUrls(`
				<base href="https://assets.example.com/static/" />
				<link rel="stylesheet" href="site.css" />
				<link rel="stylesheet" href="/root.css" />
			`)
		).toEqual([
			'https://assets.example.com/static/site.css',
			'https://assets.example.com/root.css'
		]);
	});

	it('resolves relative page URLs against the current document', () => {
		const documentUrl = new URL('/pages/page.html', document.baseURI).href;
		expect(getUrls('<link rel="stylesheet" href="style.css" />', '/pages/page.html')).toEqual([
			new URL('style.css', documentUrl).href
		]);
	});

	it('skips empty, invalid, and non-http(s) URLs', () => {
		expect(
			getUrls(`
				<link rel="stylesheet" href="" />
				<link rel="stylesheet" href="   " />
				<link rel="stylesheet" href="data:text/css,body{}" />
				<link rel="stylesheet" href="blob:https://example.com/id" />
				<link rel="stylesheet" href="javascript:alert(1)" />
				<link rel="stylesheet" href="mailto:test@example.com" />
				<link rel="stylesheet" href="http://[invalid" />
			`)
		).toEqual([]);
	});

	it('ignores stylesheets inside noscript elements', () => {
		expect(
			getUrls(`
				<noscript><link rel="stylesheet" href="/fallback.css" /></noscript>
				<link rel="stylesheet" href="/regular.css" />
			`)
		).toEqual(['http://localhost/regular.css']);
	});

	it('handles empty and malformed documents', () => {
		expect(getStylesheets('', pageUrl)).toEqual([]);
		expect(
			getStylesheets('<html><head><link rel="stylesheet" href="style.css">', pageUrl)
		).toEqual([{ url: 'http://localhost/pages/style.css', crossorigin: null }]);
	});
});

describe('prefetchStylesheets', () => {
	it('adds native prefetch hints to the document head', () => {
		const added = prefetchStylesheets(
			page(`
				<link rel="stylesheet" href="/assets/site.css" />
				<link rel="stylesheet" href="https://cdn.example.com/theme.css" crossorigin="anonymous" />
			`),
			pageUrl
		);
		expect(added).toEqual([
			'http://localhost/assets/site.css',
			'https://cdn.example.com/theme.css'
		]);
		expect(
			prefetchLinks().map((link) => ({
				rel: link.getAttribute('rel'),
				as: link.getAttribute('as'),
				href: link.getAttribute('href'),
				crossorigin: link.getAttribute('crossorigin')
			}))
		).toEqual([
			{
				rel: 'prefetch',
				as: 'style',
				href: 'http://localhost/assets/site.css',
				crossorigin: null
			},
			{
				rel: 'prefetch',
				as: 'style',
				href: 'https://cdn.example.com/theme.css',
				crossorigin: 'anonymous'
			}
		]);
	});

	it('skips duplicate stylesheets and existing prefetch hints', () => {
		document.head.innerHTML = `
			<link rel="prefetch" href="/assets/existing.css" />
			<link rel="prefetch modulepreload" href="/assets/module.css" />
		`;
		const origin = new URL(document.baseURI).origin;
		const added = prefetchStylesheets(
			page(`
				<link rel="stylesheet" href="/assets/existing.css" />
				<link rel="stylesheet" href="/assets/module.css" />
				<link rel="stylesheet" href="/assets/new.css" />
				<link rel="stylesheet" href="/assets/new.css#again" />
				<link rel="stylesheet" href="/assets/new.css?v=2" />
			`),
			`${origin}/pages/page.html`
		);
		expect(added).toEqual([`${origin}/assets/new.css`, `${origin}/assets/new.css?v=2`]);
		expect(prefetchLinks()).toHaveLength(4);
	});

	it('skips URLs that were prefetched in an earlier call', () => {
		const html = page('<link rel="stylesheet" href="/assets/site.css" />');
		const prefetched = new Set<string>();
		expect(prefetchStylesheets(html, pageUrl, prefetched)).toEqual([
			'http://localhost/assets/site.css'
		]);
		// Even if the hint is removed from the DOM, the passed set still deduplicates
		document.head.innerHTML = '';
		expect(prefetchStylesheets(html, pageUrl, prefetched)).toEqual([]);
		expect(prefetched).toEqual(new Set(['http://localhost/assets/site.css']));
	});

	it('recognizes relative existing prefetch hints', () => {
		document.head.innerHTML = '<link rel="prefetch" href="/assets/site.css" />';
		const html = page('<link rel="stylesheet" href="/assets/site.css" />');
		const origin = new URL(document.baseURI).origin;
		expect(prefetchStylesheets(html, `${origin}/pages/page.html`)).toEqual([]);
		expect(prefetchLinks()).toHaveLength(1);
	});

	it('does not add hints when there are no stylesheets', () => {
		const html = page('<link rel="preload" href="/asset.js" as="script" />');
		expect(prefetchStylesheets(html, pageUrl)).toEqual([]);
		expect(document.head.querySelectorAll('link')).toHaveLength(0);
	});
});
