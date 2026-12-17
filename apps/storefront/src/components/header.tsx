import Link from 'next/link';
import { sameDay } from '@/lib/delivery';
import { href } from '@/lib/navigation';
import { getCustomer } from '@/lib/customer';
import { api, type Store } from '@/lib/server';
import { meWords } from '@/lib/words';
import type { Shop } from '@/lib/shop';
import type { MenuEntry, ProductCard } from '@/lib/types';
import { themeOf } from '@/themes';
import type { MenuItem } from '@/themes/matilda-flower';
import { Cutoff } from './countdown';
import { Picture } from './picture';
import { Price } from './product-card';
import { type NavEntry, type NavLink, SiteHeader } from './site-header';
import { SearchPanel } from './search-panel';

export async function Header({ store, shop }: { store: Store; shop: Shop }) {
  const { theme, say } = themeOf(store);
  const path = (to: string) => href(store.base, { kind: 'PATH', path: to });
  const word = (key: keyof NonNullable<typeof theme>['text'], fallback: string) =>
    theme ? say(theme.text[key]) : fallback;

  /** An entry of a published menu, or of the category tree. */
  const fromMenu = (e: MenuEntry): NavEntry => {
    const link = (m: MenuEntry): NavLink => ({
      label: m.label,
      href: m.link ? href(store.base, m.link) : null,
    });
    const nested = e.children.filter((c) => c.children.length);
    const leaves = e.children.filter((c) => !c.children.length);
    return {
      ...link(e),
      columns: [
        ...(leaves.length ? [{ title: e.label, links: leaves.map(link) }] : []),
        ...nested.map((c) => ({ title: c.label, links: c.children.map(link) })),
      ],
      panel: null,
      all: null,
    };
  };

  const attribute = (key: string) => shop.attributes.find((a) => a.key === key)?.values ?? [];

  /** The photos inside a menu panel: the first product of the category or collection. */
  const photos = async (item: MenuItem) => {
    const found = await Promise.all(
      (item.features ?? []).map(async (f) => {
        const query: Record<string, string> | null =
          f.category && shop.categories.has(f.category)
            ? { category: f.category }
            : f.collection && shop.collections.has(f.collection)
              ? { collection: f.collection }
              : null;
        if (!query) return null;
        const list = await api<{ items: ProductCard[] }>('/catalog/products', {
          ...store.query,
          ...query,
          limit: '1',
        });
        const product = list?.items[0];
        const to = f.category ? `/${f.category}` : `/collections/${f.collection}`;
        return product ? { product, to, label: say(f.label) } : null;
      }),
    );
    const features = found.flatMap((f) => f ?? []);
    return features.length ? (
      <div className="mfeat">
        {features.map((f) => (
          <Link key={f.to} href={path(f.to)}>
            <figure>
              <Picture image={f.product.image} sizes="240px" alt="" />
            </figure>
            {f.label}
            <small>
              <Price
                store={store}
                product={{ ...f.product, price: { ...f.product.price, from: true } }}
              />
            </small>
          </Link>
        ))}
      </div>
    ) : null;
  };

  /** An entry of the brand's designed menu; links to things that do not exist are left out. */
  const designed = async (item: MenuItem): Promise<NavEntry> => ({
    label: say(item.label),
    href: item.path ? path(item.path) : null,
    columns: (item.columns ?? [])
      .map((column) => ({
        title: say(column.title),
        links: [
          ...(column.categories ?? []).flatMap((slug) => {
            const found = shop.categories.get(slug);
            return found ? [{ label: found.name, href: path(`/${slug}`) }] : [];
          }),
          ...(column.collections ?? []).flatMap((slug) => {
            const found = shop.collections.get(slug);
            return found ? [{ label: found.name, href: path(`/collections/${slug}`) }] : [];
          }),
          ...(column.filter
            ? attribute(column.filter.key).map((v) => ({
                label: v.label,
                href: path(`/${column.filter?.category}?attr=${column.filter?.key}:${v.key}`),
                swatch: v.colorHex,
              }))
            : []),
          ...(column.stems ?? []).flatMap((size) => {
            const keys = attribute('stems')
              .map((v) => v.key)
              .filter((k) => Number(k) >= size.from && Number(k) <= size.to);
            return keys.length
              ? [
                  {
                    label: say(size.label),
                    href: path(`/flowers?attr=stems:${keys.join(',')}`),
                  },
                ]
              : [];
          }),
        ],
      }))
      .filter((column) => column.links.length),
    all: item.all ? { label: say(item.all.label), href: path(item.all.path) } : null,
    panel: await photos(item),
  });

  const menu = (theme?.menu ?? []).filter((m) => !m.needs || shop.categories.has(m.needs));
  const [customer, own, areas, today] = await Promise.all([
    getCustomer().catch(() => null),
    theme ? Promise.all(menu.map(designed)) : shop.fallback.map(fromMenu),
    api<{ items: Array<{ code: string; name: string; level: string; deliverable: boolean }> }>(
      '/delivery/areas',
      store.query,
    ),
    sameDay(store),
  ]);
  const entries = shop.published.HEADER.length ? shop.published.HEADER.map(fromMenu) : own;
  const cities = (areas?.items ?? [])
    .filter((a) => a.level === 'EMIRATE' && a.deliverable)
    .map((a) => ({ code: a.code, name: a.name }));
  const me = meWords(store)?.me;
  const other = store.market.languages.find((l) => l.code !== store.language.code);

  return (
    <SiteHeader
      entries={entries}
      mobile={shop.published.MOBILE.length ? shop.published.MOBILE.map(fromMenu) : entries}
      cities={cities}
      base={store.base}
      tracking={store.market.orderTrackingEnabled}
      logo={`/brands/${store.brand.themeKey}/logo.png`}
      brand={store.brand.name}
      language={other ? { code: other.code, name: other.nativeName } : null}
      sameDayHref={today.cutoffAt ? path('/search?sameday=1') : null}
      cutoff={
        today.cutoffAt && theme ? (
          <Cutoff
            until={today.cutoffAt}
            before={say(theme.text.orderWithin)}
            after={say(theme.text.forToday)}
          />
        ) : null
      }
      panel={
        theme ? (
          <SearchPanel
            base={store.base}
            language={store.language.code}
            terms={theme.searchHint.words.map(say)}
            words={Object.fromEntries(
              Object.entries(theme.searchPanel).map(([key, value]) => [key, say(value)]),
            )}
          />
        ) : null
      }
      hint={
        theme
          ? {
              start: say(theme.searchHint.start),
              words: theme.searchHint.words.map(say),
              icons: theme.searchHint.icons,
            }
          : null
      }
      account={
        customer && me
          ? {
              name: customer.fullName,
              email: customer.email,
              market: store.market.code,
              orders: me.n1,
              details: me.n2,
              addresses: me.n3,
              signOut: me.n4,
            }
          : null
      }
      words={{
        menu: word('menu', 'Menu'),
        close: word('close', 'Close'),
        shop: word('shop', 'Shop'),
        search: word('search', 'Search'),
        account: word('account', 'Account'),
        cart: word('cart', 'Cart'),
        deliverTo: word('deliverTo', 'Deliver to'),
        where: word('where', 'Where should we deliver?'),
        sameDay: word('sameDay', 'Same-day'),
        track: word('track', 'Track an order'),
      }}
    />
  );
}
