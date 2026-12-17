import { PAGE } from '@/lib/paging';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { href } from '@/lib/navigation';
import { api, type Store } from '@/lib/server';
import type { Shop } from '@/lib/shop';
import type { Category, Filters, ProductCard as Product } from '@/lib/types';
import { themeOf } from '@/themes';
import { Arrow } from './icons';
import { ProductCard } from './product-card';
import { type Choice, type Selected, ShopPanel } from './shop-panel';
import '@/styles/shop.css';

export type SearchParams = Record<string, string | string[] | undefined>;
export interface Scope {
  category?: string;
  collection?: string;
  q?: string;
}

const SLUGS = /^[\p{L}\p{N}-]+(,[\p{L}\p{N}-]+)*$/u;
const isSort = (v: string): v is Selected['sort'] =>
  v === 'newest' || v === 'price_asc' || v === 'price_desc';

/** Only what the shop understands is taken from the address; anything else is ignored. */
function read(search: SearchParams, shop: Shop): Selected {
  const one = (key: string) => [search[key]].flat()[0] ?? '';
  const list = (key: string) => (SLUGS.test(one(key)) ? one(key).split(',') : []);
  const attr: Record<string, string[]> = {};
  for (const item of [search.attr ?? []].flat()) {
    const [key = '', values = ''] = item.split(':');
    if (SLUGS.test(key) && SLUGS.test(values)) attr[key] = values.split(',').slice(0, 30);
  }
  const money = (key: string) => (/^\d{1,6}$/.test(one(key)) ? Number(one(key)) : null);
  const [min, max] = [money('min'), money('max')];
  const sort = one('sort');
  const show = Number(one('show'));
  return {
    sort: isSort(sort) ? sort : '',
    attr,
    min: min !== null && max !== null && min > max ? null : min,
    max,
    who: list('who').filter((slug) => shop.categories.has(slug)),
    flower: list('flower').filter((slug) => shop.categories.has(slug)),
    show: Number.isInteger(show) && show > PAGE && show <= 240 ? show : PAGE,
  };
}

/** The shop page of the mockup, for a category, a collection or a search. */
export async function Listing({
  store,
  shop,
  scope,
  title,
  search,
}: {
  store: Store;
  shop: Shop;
  scope: Scope;
  title: string;
  search: SearchParams;
}) {
  const { theme, say } = themeOf(store);
  if (!theme) notFound();
  const path = (to: string) => href(store.base, { kind: 'PATH', path: to });
  const chosen = read(search, shop);
  const base: Record<string, string> = { ...store.query };
  for (const [key, value] of Object.entries(scope)) if (value) base[key] = String(value);

  /** The list's query; `skip` swaps one group for a single value, to count what it would give. */
  const query = (skip?: 'who' | 'flower', only?: string) => {
    const q = new URLSearchParams(base);
    for (const [key, values] of Object.entries(chosen.attr)) {
      q.append('attr', `${key}:${values.join(',')}`);
    }
    for (const group of ['who', 'flower'] as const) {
      const slugs = group === skip ? (only ? [only] : []) : chosen[group];
      if (slugs.length) q.append('within', slugs.join(','));
    }
    if (chosen.min !== null) q.set('minPrice', String(chosen.min * 100));
    if (chosen.max !== null) q.set('maxPrice', String(chosen.max * 100));
    return q;
  };
  const list = (q: URLSearchParams, limit: number, page = 1) => {
    q.set('limit', String(limit));
    q.set('page', String(page));
    return api<{ total: number; items: Product[] }>('/catalog/products', q);
  };

  const pages = await Promise.all(
    Array.from({ length: Math.ceil(chosen.show / PAGE) }, (_, i) => {
      const q = query();
      if (chosen.sort) q.set('sort', chosen.sort);
      return list(q, PAGE, i + 1);
    }),
  );
  const total = pages[0]?.total ?? 0;
  const items = pages.flatMap((p) => p?.items ?? []);
  const filters = await api<Filters>('/catalog/filters', base);

  const named = (slugs: string[]) => slugs.flatMap((slug) => shop.categories.get(slug) ?? []);
  const count = async (q: URLSearchParams) => (await list(q, 1))?.total ?? 0;
  const counted = (categories: Category[], group: 'who' | 'flower') =>
    Promise.all(
      categories.map(async (c) => ({
        key: c.slug,
        label: c.name,
        count: await count(query(group, c.slug)),
      })),
    );

  // The side list: the occasion pages, or else the pages next to this one.
  const current = scope.category;
  const occasion = !!current && theme.shopOccasions.includes(current);
  const parent = [...shop.categories.values()].find((c) =>
    c.children.some((child) => child.slug === current),
  );
  const siblings = occasion
    ? named(theme.shopOccasions)
    : current
      ? (parent?.children ?? shop.categories.get(current)?.children ?? [])
      : [];
  const links = scope.collection
    ? [...shop.collections.values()].map((c) => ({
        slug: c.slug,
        name: c.name,
        to: `/collections/${c.slug}`,
        query: { collection: c.slug },
      }))
    : (siblings.length ? siblings : named(theme.flowerKinds)).map((c) => ({
        slug: c.slug,
        name: c.name,
        to: `/${c.slug}`,
        query: { category: c.slug },
      }));
  const nav = await Promise.all(
    links.map(async (l) => ({
      slug: l.slug,
      name: l.name,
      href: path(l.to),
      current: l.slug === (scope.collection ?? current),
      count: await count(new URLSearchParams({ ...store.query, ...l.query })),
    })),
  );

  const [who, flower] = await Promise.all([
    occasion ? counted(named(theme.forWhom), 'who') : [],
    current && theme.flowerKinds.includes(current)
      ? []
      : counted(named(theme.flowerKinds), 'flower'),
  ]);
  const values = (key: string) => filters?.attributes.find((a) => a.key === key)?.values ?? [];
  const colours: Choice[] = values('colour').map((v) => ({
    key: v.key,
    label: v.label,
    hex: v.colorHex,
  }));
  const sizes = theme.stemSizes.flatMap((size) => {
    const keys = values('stems')
      .map((v) => v.key)
      .filter((k) => Number(k) >= size.from && Number(k) <= size.to);
    return keys.length ? [{ key: size.key, label: say(size.label), keys }] : [];
  });
  const range = filters?.price
    ? {
        min: Math.floor(filters.price.min / 1000) * 10,
        max: Math.ceil(filters.price.max / 1000) * 10,
        currency: filters.price.currency,
      }
    : null;
  const word = (key: keyof typeof theme.text) => say(theme.text[key]);

  return (
    <ShopPanel
      selected={chosen}
      total={total}
      nav={nav}
      who={who.filter((c) => c.count || chosen.who.includes(c.key))}
      flower={flower.filter((c) => c.count || chosen.flower.includes(c.key))}
      colours={colours}
      sizes={sizes}
      range={range && range.max > range.min ? range : null}
      words={{
        filterSort: word('filterSort'),
        filters: word('filters'),
        sortBy: word('sortBy'),
        mostLoved: word('mostLoved'),
        newest: word('newest'),
        priceLow: word('priceLow'),
        priceHigh: word('priceHigh'),
        category: word('category'),
        price: word('price'),
        lowest: word('lowest'),
        highest: word('highest'),
        colour: word('colour'),
        size: word('size'),
        flower: word('flower'),
        clear: word('clear'),
        clearAll: word('clearAll'),
        clearSearch: word('clearSearch'),
        show: word('show'),
        close: word('close'),
        remove: word('remove'),
      }}
      head={
        <>
          <nav className="crumb" aria-label={word('breadcrumb')}>
            <Link href={store.home}>{word('home')}</Link>
            {parent && (
              <>
                <span aria-hidden>/</span>
                <Link href={path(`/${parent.slug}`)}>{parent.name}</Link>
              </>
            )}
          </nav>
          <div className="title">
            <h1 id="h1">{title}</h1>
            <span>
              {total} {word('items')}
            </span>
          </div>
        </>
      }
      foot={
        total > 0 && (
          <div className="more">
            <p>
              {word('showing')} {items.length} {word('of')} {total}
            </p>
            <div className="meter" aria-hidden>
              <b style={{ width: `${(items.length / total) * 100}%` }} />
            </div>
          </div>
        )
      }
      more={items.length < total && chosen.show < 240 ? word('loadMore') : null}
      none={total ? null : word('noMatch')}
    >
      {items.flatMap((p, i) => {
        const card = <ProductCard key={p.id} store={store} product={p} index={i % PAGE} />;
        // The picture tile sits after the sixth product.
        // Only when the tile leaves every row full: 14, 42, ... products with the tile make whole rows.
        return i === 5 && items.length > 6 && items.length % 4 === 2 && !chosen.who.length
          ? [
              card,
              <Link key="tile" className="edit" href={path('/collections/signature')}>
                {/* eslint-disable-next-line @next/next/no-img-element -- a brand photo */}
                <img alt="" src={theme.shopTile.photo} loading="lazy" />
                <p>
                  {say(theme.shopTile.text)} <Arrow />
                </p>
              </Link>,
            ]
          : [card];
      })}
    </ShopPanel>
  );
}
