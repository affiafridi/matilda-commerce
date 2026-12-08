import Link from 'next/link';
import type { CSSProperties } from 'react';
import { Finder } from '@/components/finder';
import { SectionView } from '@/components/home-sections';
import { Arrow } from '@/components/icons';
import { Picture } from '@/components/picture';
import { Price, ProductCard } from '@/components/product-card';
import { translator } from '@/i18n';
import { href } from '@/lib/navigation';
import { api, getStore, type Store } from '@/lib/server';
import { countOf, loadShop, productsBySlug } from '@/lib/shop';
import type { Section } from '@/lib/types';
import { themeOf } from '@/themes';

/** Where a square close-up centres and how far it zooms (custom properties read by the CSS). */
function zoomOn(at: string, zoom: number) {
  const style: CSSProperties & Record<`--${string}`, string | number> = { '--o': at, '--z': zoom };
  return style;
}

/** Tomorrow in the market's time zone, as a date and as a short label. */
function tomorrowIn(store: Store) {
  const day = new Date(Date.now() + 86_400_000);
  const zone = store.market.timezone;
  return {
    date: new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(day),
    label: new Intl.DateTimeFormat(store.language.code === 'ar' ? 'ar-AE' : 'en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone: zone,
    }).format(day),
  };
}

/** The homepage staff published; until there is one, the brand's designed home page. */
export default async function Home({
  params,
}: {
  params: Promise<{ country: string; lang: string }>;
}) {
  const { country, lang } = await params;
  const store = await getStore(country, lang);
  const published = await api<{ sections: Section[] }>('/content/homepage', store.query);
  if (published?.sections.length) {
    return (
      <>
        <h1 className="vh">{store.brand.name}</h1>
        {published.sections.map((section, i) => (
          <SectionView key={i} store={store} section={section} first={i === 0} />
        ))}
      </>
    );
  }

  const t = translator(store.language.code);
  const { theme, say } = themeOf(store);
  const shop = await loadShop(store);
  const path = (to: string) => href(store.base, { kind: 'PATH', path: to });
  const spec = theme?.home;
  const photos = await productsBySlug(
    store,
    spec
      ? [
          ...spec.lead,
          ...spec.banners.map((b) => b.product),
          ...spec.tiles.map((x) => x.photo),
        ].join(',')
      : '',
  );
  const named = (spec?.lead ?? []).flatMap((slug) => photos.get(slug) ?? []);
  const lead = (named.length === 3 ? named : shop.newest.filter((p) => p.image)).slice(0, 3);
  // Each photo appears once on the page, as in the design.
  const shown = new Set([...lead, ...photos.values()].map((p) => p.slug));
  const newest = shop.newest.filter((p) => !shown.has(p.slug)).slice(0, 3);

  const tiles = await Promise.all(
    (spec?.tiles ?? []).map(async (tile) => {
      const target: { name: string | undefined; to: string; query: Record<string, string> } =
        'category' in tile
          ? {
              name: shop.categories.get(tile.category)?.name,
              to: `/categories/${tile.category}`,
              query: { category: tile.category },
            }
          : 'collection' in tile
            ? {
                name: shop.collections.get(tile.collection)?.name,
                to: `/collections/${tile.collection}`,
                query: { collection: tile.collection },
              }
            : {
                name: say(tile.label),
                to: `/categories/flowers?attr=colour:${tile.colour}`,
                query: { attr: `colour:${tile.colour}` },
              };
      return { ...tile, ...target, count: target.name ? await countOf(store, target.query) : 0 };
    }),
  );
  const areas = theme
    ? ((
        await api<{ items: Array<{ code: string; name: string; deliverable: boolean }> }>(
          '/delivery/areas',
          store.query,
        )
      )?.items.filter((a) => a.deliverable) ?? [])
    : [];

  return (
    <>
      {!theme && <h1 className="vh">{store.brand.name}</h1>}
      {lead.length === 3 && (
        <div className="tri">
          {lead.map((p) => (
            <Link key={p.id} href={path(`/products/${p.slug}`)}>
              <Picture image={p.image} sizes="(max-width: 600px) 82vw, 33vw" eager alt="" />
              <span>{p.name}</span>
            </Link>
          ))}
        </div>
      )}
      {theme && (
        <Finder
          locale={store.language.code === 'ar' ? 'ar-AE' : 'en-GB'}
          action={path('/search')}
          areas={areas}
          tomorrow={tomorrowIn(store)}
          words={{
            headline: say(theme.text.headline),
            intro: say(theme.text.finderIntro),
            deliverTo: say(theme.text.deliverTo),
            chooseArea: say(theme.text.chooseArea),
            deliveryDay: say(theme.text.deliveryDay),
            today: say(theme.text.today),
            orderBy: say(theme.text.orderBy),
            tomorrow: say(theme.text.tomorrow),
            anotherDay: say(theme.text.anotherDay),
            pickDate: say(theme.text.pickDate),
            deliveryDate: say(theme.text.deliveryDate),
            show: say(theme.text.show),
            open: say(theme.text.sameDayOpen),
          }}
        />
      )}
      {spec && (
        <div className="banners">
          {spec.banners.map((banner) => {
            const product = photos.get(banner.product);
            return product ? (
              <Link key={banner.product} className="banner" href={path(banner.path)}>
                <figure>
                  <Picture image={product.image} sizes="(max-width: 980px) 100vw, 50vw" alt="" />
                  <span className="flag">
                    {banner.flag === 'price' ? (
                      <Price store={store} product={product} />
                    ) : (
                      say(banner.flag)
                    )}
                  </span>
                </figure>
                <div className="txt">
                  <div>
                    <h2>{say(banner.title)}</h2>
                    <p>{say(banner.text)}</p>
                  </div>
                  <span className="go" aria-hidden>
                    <Arrow />
                  </span>
                </div>
              </Link>
            ) : null;
          })}
        </div>
      )}
      {theme && tiles.some((tile) => tile.count) && (
        <section className="sect">
          <div className="top">
            <h2>{say(theme.text.shopByFlower)}</h2>
            <Link className="u" href={path('/categories/flowers')}>
              {say(theme.text.viewAll)}
            </Link>
          </div>
          <div className="cats">
            {tiles.map((tile) =>
              tile.name && tile.count ? (
                <Link key={tile.to} href={path(tile.to)}>
                  <figure>
                    <span className="zoom" style={zoomOn(tile.at, tile.zoom)}>
                      <Picture
                        image={photos.get(tile.photo)?.image ?? null}
                        sizes="(max-width: 980px) 90vw, 40vw"
                        alt=""
                      />
                    </span>
                  </figure>
                  {tile.name}
                  <small>
                    {tile.count} {say(theme.text.bouquets)}
                  </small>
                </Link>
              ) : null,
            )}
          </div>
        </section>
      )}
      {newest.length > 0 && (
        <section className="sect">
          <div className="top">
            <h2>{t('newArrivals')}</h2>
            {theme && shop.collections.has('new-arrivals') && (
              <Link className="u" href={path('/collections/new-arrivals')}>
                {say(theme.text.viewAll)}
              </Link>
            )}
          </div>
          <div className="grid three">
            {newest.map((p) => (
              <ProductCard key={p.id} store={store} product={p} />
            ))}
          </div>
        </section>
      )}
    </>
  );
}
