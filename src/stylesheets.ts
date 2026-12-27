type Stylesheet = {
	url: string;
	crossorigin: string | null;
};

/** Split a rel attribute into its lowercase tokens. */
function getRelTokens(element: Element): string[] {
	return (element.getAttribute('rel') ?? '').toLowerCase().split(/\s+/).filter(Boolean);
}

/**
 * Resolve a URL against a base URL and strip the fragment.
 * Returns undefined for empty, invalid, or non-http(s) URLs.
 */
function resolveUrl(href: string, base: string): string | undefined {
	if (!href) return undefined;
	try {
		const url = new URL(href, base);
		if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
		url.hash = '';
		return url.href;
	} catch {
		return undefined;
	}
}

/** Get the absolute URL of a page, resolving relative URLs against the current document. */
function getPageUrl(pageUrl: string): string {
	try {
		return new URL(pageUrl, document.baseURI).href;
	} catch {
		return pageUrl;
	}
}

/**
 * Extract all stylesheet links from the head of a page's HTML.
 * Relative URLs are resolved against the page URL, taking a `<base>` element into account.
 */
export function getStylesheets(html: string, pageUrl: string): Stylesheet[] {
	const page = new DOMParser().parseFromString(html, 'text/html');
	const url = getPageUrl(pageUrl);
	const baseHref = page.head?.querySelector('base[href]')?.getAttribute('href')?.trim();
	const baseUrl = (baseHref ? resolveUrl(baseHref, url) : undefined) ?? url;

	const stylesheets: Stylesheet[] = [];
	const links = page.head?.querySelectorAll<HTMLLinkElement>('link[href]') ?? [];
	for (const link of Array.from(links)) {
		if (!getRelTokens(link).includes('stylesheet')) continue;
		// Stylesheets in noscript elements are not loaded while scripts are enabled
		if (link.closest('noscript')) continue;
		const href = link.getAttribute('href')?.trim() ?? '';
		const stylesheetUrl = resolveUrl(href, baseUrl);
		if (!stylesheetUrl) continue;
		// Only add the first occurrence of duplicate stylesheets
		if (stylesheets.some((stylesheet) => stylesheet.url === stylesheetUrl)) continue;
		stylesheets.push({ url: stylesheetUrl, crossorigin: link.getAttribute('crossorigin') });
	}
	return stylesheets;
}

/**
 * Prefetch all stylesheets in the head of a page by adding native prefetch hints.
 * Stylesheets that are already prefetched or present in the passed set are skipped.
 * Returns the URLs for which prefetch hints were added.
 */
export function prefetchStylesheets(
	html: string,
	pageUrl: string,
	prefetched: Set<string> = new Set()
): string[] {
	const seen = new Set(prefetched);

	// Respect prefetch hints that are already present in the current document
	const links = document.querySelectorAll<HTMLLinkElement>('link[rel][href]');
	for (const link of Array.from(links)) {
		if (!getRelTokens(link).includes('prefetch')) continue;
		const href = link.getAttribute('href')?.trim() ?? '';
		const url = resolveUrl(href, document.baseURI);
		if (url) seen.add(url);
	}

	const added: string[] = [];
	for (const { url, crossorigin } of getStylesheets(html, pageUrl)) {
		if (seen.has(url)) continue;
		seen.add(url);
		prefetched.add(url);

		const link = document.createElement('link');
		link.setAttribute('rel', 'prefetch');
		link.setAttribute('as', 'style');
		link.setAttribute('href', url);
		if (crossorigin !== null) link.setAttribute('crossorigin', crossorigin);
		document.head.append(link);
		added.push(url);
	}

	return added;
}
