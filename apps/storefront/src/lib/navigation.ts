import type { Category, Collection, MenuEntry, PublicLink } from './types';

const SEGMENT = {
  PAGE: 'pages',
  BLOG_POST: 'blog',
  CATEGORY: 'categories',
  COLLECTION: 'collections',
  PRODUCT: 'products',
} as const;

/** The address of a link under a market and language, e.g. /ae/en/products/rose. */
export function href(base: string, link: PublicLink): string {
  if (link.kind === 'EXTERNAL') return link.url;
  if (link.kind === 'PATH') return link.path === '/' ? base : `${base}${link.path}`;
  return `${base}/${SEGMENT[link.kind]}/${encodeURIComponent(link.slug)}`;
}

/** The same page in another language: only the second part of the address changes. */
export function inLanguage(pathname: string, language: string): string {
  const parts = pathname.split('/');
  parts[2] = language;
  return parts.join('/');
}

const fromCategory = (c: Category): MenuEntry => ({
  label: c.name,
  link: { kind: 'CATEGORY', slug: c.slug },
  children: c.children.map(fromCategory),
});

/** The menu staff published; until they publish one, the categories and collections. */
export function shopMenu(
  published: MenuEntry[],
  categories: Category[],
  collections: Collection[],
  collectionsLabel: string,
): MenuEntry[] {
  if (published.length) return published;
  const entries = categories.map(fromCategory);
  if (collections.length) {
    entries.push({
      label: collectionsLabel,
      link: null,
      children: collections.map((c) => ({
        label: c.name,
        link: { kind: 'COLLECTION', slug: c.slug },
        children: [],
      })),
    });
  }
  return entries;
}
