import type { Category, Collection, MenuEntry, PublicLink } from './types';

const SEGMENT = {
  BLOG_POST: 'blog',
  COLLECTION: 'collections',
  PRODUCT: 'product',
} as const;

/** The address of a link under a language, e.g. /product/rose or /ar/product/rose; a category or page is /roses or /our-story. */
export function href(base: string, link: PublicLink): string {
  if (link.kind === 'EXTERNAL') return link.url;
  if (link.kind === 'PATH') return link.path === '/' ? base || '/' : `${base}${link.path}`;
  const section = link.kind === 'CATEGORY' || link.kind === 'PAGE' ? '' : `/${SEGMENT[link.kind]}`;
  return `${base}${section}/${encodeURIComponent(link.slug)}`;
}

/** The same page in another language. English has no prefix. */
export function inLanguage(pathname: string, language: string): string {
  const bare = pathname.replace(/^\/(en|ar)(?=\/|$)/, '').replace(/^\/$/, '');
  return language === 'en' ? bare || '/' : `/${language}${bare}`;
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
