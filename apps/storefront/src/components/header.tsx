import Link from 'next/link';
import { translator } from '@/i18n';
import { href } from '@/lib/navigation';
import type { Store } from '@/lib/server';
import { productsBySlug, type Shop } from '@/lib/shop';
import type { MenuEntry } from '@/lib/types';
import { themeOf } from '@/themes';
import type { MenuItem } from '@/themes/matilda-flower';
import { BranchPicker } from './branch-picker';
import { AccountIcon, BagIcon, SearchIcon } from './icons';
import { LanguageSwitch } from './language-switch';
import { type NavEntry, type NavLink, Navigation } from './navigation-menu';
import { Picture } from './picture';
import { Price } from './product-card';

export async function Header({ store, shop }: { store: Store; shop: Shop }) {
  const t = translator(store.language.code);
  const { theme, say } = themeOf(store);
  const path = (to: string) => href(store.base, { kind: 'PATH', path: to });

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
      all: e.link ? { label: t('allOf', { name: e.label }), href: href(store.base, e.link) } : null,
    };
  };

  const designedMenu = (theme?.menu ?? []) as MenuItem[];
  const photos = await productsBySlug(
    store,
    designedMenu.flatMap((m) => m.features?.map((f) => f.product) ?? []).join(','),
  );
  const attribute = (key: string) => shop.attributes.find((a) => a.key === key)?.values ?? [];

  /** An entry of the brand's designed menu; links to things that do not exist are left out. */
  const designed = (item: MenuItem): NavEntry => ({
    label: say(item.label),
    href: item.path ? path(item.path) : null,
    columns: (item.columns ?? [])
      .map((column) => ({
        title: say(column.title),
        links: [
          ...(column.categories ?? []).flatMap((slug) => {
            const found = shop.categories.get(slug);
            return found ? [{ label: found.name, href: path(`/categories/${slug}`) }] : [];
          }),
          ...(column.collections ?? []).flatMap((slug) => {
            const found = shop.collections.get(slug);
            return found ? [{ label: found.name, href: path(`/collections/${slug}`) }] : [];
          }),
          ...(column.filter
            ? attribute(column.filter.key).map((v) => ({
                label: v.label,
                href: path(
                  `/categories/${column.filter?.category}?attr=${column.filter?.key}:${v.key}`,
                ),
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
                    href: path(`/categories/flowers?attr=stems:${keys.join(',')}`),
                  },
                ]
              : [];
          }),
        ],
      }))
      .filter((column) => column.links.length),
    all: item.all ? { label: say(item.all.label), href: path(item.all.path) } : null,
    panel: item.features ? (
      <div className="mfeat">
        {item.features.map((f) => {
          const product = photos.get(f.product);
          return product ? (
            <Link key={f.product} href={path(f.path)}>
              <figure>
                <Picture image={product.image} sizes="240px" alt="" />
              </figure>
              {say(f.label)}
              <small>
                <Price store={store} product={product} />
              </small>
            </Link>
          ) : null;
        })}
      </div>
    ) : null,
  });

  const own = theme ? designedMenu.map(designed) : shop.fallback.map(fromMenu);
  const entries = shop.published.HEADER.length ? shop.published.HEADER.map(fromMenu) : own;
  const mobile = shop.published.MOBILE.length ? shop.published.MOBILE.map(fromMenu) : entries;
  const logo = (
    <Link className="brandmark" href={store.base}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a small fixed brand file */}
      <img
        className="logo"
        src={`/brands/${store.brand.themeKey}/logo.png`}
        alt={store.brand.name}
        width={58}
        height={63}
      />
    </Link>
  );

  return (
    <>
      <div className="util" role="region" aria-label={theme ? say(theme.text.bar) : t('language')}>
        {theme ? (
          <>
            <BranchPicker
              from={say(theme.text.from)}
              help={say(theme.text.chooseBranch)}
              branches={theme.branches.map((b) => ({ name: say(b.name), city: say(b.city) }))}
            />
            <span className="note-t">{say(theme.text.sameDay)}</span>
          </>
        ) : (
          <span />
        )}
        <LanguageSwitch
          label={t('language')}
          current={store.language.code}
          languages={store.market.languages.map((l) => ({ code: l.code, name: l.nativeName }))}
        />
      </div>
      <header className="site">
        <Navigation
          entries={entries}
          mobile={mobile}
          logo={logo}
          text={{ menu: t('menu'), close: t('close'), shop: t('shop') }}
          extra={
            theme
              ? [
                  { label: say(theme.text.account), href: path('/account') },
                  { label: say(theme.text.track), href: path('/track') },
                ]
              : []
          }
          tools={
            theme && (
              <div className="tools">
                <Link className="ico" href={path('/search')} aria-label={say(theme.text.search)}>
                  <SearchIcon />
                </Link>
                <Link
                  className="ico hide"
                  href={path('/account')}
                  aria-label={say(theme.text.account)}
                >
                  <AccountIcon />
                </Link>
                <Link className="ico" href={path('/cart')} aria-label={say(theme.text.bag)}>
                  <BagIcon />
                </Link>
              </div>
            )
          }
        />
      </header>
    </>
  );
}
