import { cache } from 'react';
import { translator } from '@/i18n';
import { shopMenu } from './navigation';
import { api, type Store } from './server';
import type { Category, Collection, Filters, Menus, ProductCard } from './types';

/** Everything the header, footer and home page share. */
export const loadShop = cache(async (store: Store) => {
  const [menus, categories, collections, filters, newest] = await Promise.all([
    api<{ menus: Menus }>('/content/menus', store.query),
    api<{ categories: Category[] }>('/catalog/categories', store.query),
    api<{ collections: Collection[] }>('/catalog/collections', store.query),
    api<Filters>('/catalog/filters', store.query),
    api<{ items: ProductCard[] }>('/catalog/products', {
      ...store.query,
      sort: 'newest',
      limit: '12',
    }),
  ]);
  const tree = categories?.categories ?? [];
  const list = collections?.collections ?? [];
  const bySlug = new Map<string, Category>();
  const walk = (all: Category[]) =>
    all.forEach((c) => {
      bySlug.set(c.slug, c);
      walk(c.children);
    });
  walk(tree);
  return {
    published: menus?.menus ?? { HEADER: [], FOOTER: [], MOBILE: [] },
    fallback: shopMenu([], tree, list, translator(store.language.code)('collections')),
    categories: bySlug,
    collections: new Map(list.map((c) => [c.slug, c])),
    attributes: filters?.attributes ?? [],
    newest: newest?.items ?? [],
  };
});

export type Shop = Awaited<ReturnType<typeof loadShop>>;

/** How many products a category, collection or filter holds right now. */
export const countOf = async (store: Store, query: Record<string, string>) =>
  (await api<{ total: number }>('/catalog/products', { ...store.query, ...query, limit: '1' }))
    ?.total ?? 0;

/** The named products a design shows; a product that is gone is simply missing. */
export const productsBySlug = cache(async (store: Store, slugs: string) => {
  const found = new Map<string, ProductCard>();
  await Promise.all(
    slugs
      .split(',')
      .filter(Boolean)
      .map(async (slug) => {
        const product = await api<ProductCard>(
          `/catalog/products/${encodeURIComponent(slug)}`,
          store.query,
        );
        if (product) found.set(slug, product);
      }),
  );
  return found;
});
