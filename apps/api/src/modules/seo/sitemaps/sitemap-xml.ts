import { XML_HEADER, element } from '../xml';

/** The sitemap protocol allows 50 000; smaller files stay well under its size limit too. */
export const SITEMAP_URL_LIMIT = 10_000;

export interface SitemapUrl {
  loc: string;
  lastModified?: Date | null;
}

const NAMESPACE = 'http://www.sitemaps.org/schemas/sitemap/0.9';

export function urlSet(urls: readonly SitemapUrl[]): string {
  const entries = urls.map((u) =>
    [
      '<url>',
      element('loc', u.loc),
      u.lastModified ? element('lastmod', u.lastModified.toISOString()) : '',
      '</url>',
    ].join(''),
  );
  return `${XML_HEADER}<urlset xmlns="${NAMESPACE}">\n${entries.join('\n')}\n</urlset>\n`;
}

export function sitemapIndex(locations: readonly string[]): string {
  const entries = locations.map((loc) => `<sitemap>${element('loc', loc)}</sitemap>`);
  return `${XML_HEADER}<sitemapindex xmlns="${NAMESPACE}">\n${entries.join('\n')}\n</sitemapindex>\n`;
}
