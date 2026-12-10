import Link from 'next/link';
import { sameDay } from '@/lib/delivery';
import { href } from '@/lib/navigation';
import { api, type Store } from '@/lib/server';
import type { Shop } from '@/lib/shop';
import type { ProductCard as Product } from '@/lib/types';
import { themeOf } from '@/themes';
import type { Query, Text, Theme } from '@/themes/matilda-flower';
import { Clock } from './countdown';
import { Hero } from './hero';
import { Arrow, PROMISE } from './icons';
import { Picture } from './picture';
import { ProductCard } from './product-card';
import { Scroller, Tabs } from './rows';

/** The home page of the approved mockup, filled with the shop's own products. */
export async function DesignedHome({
  store,
  shop,
  theme,
}: {
  store: Store;
  shop: Shop;
  theme: Theme;
}) {
  const { say } = themeOf(store);
  const path = (to: string) => href(store.base, { kind: 'PATH', path: to });
  const products = async (query: Query, limit: number) =>
    (await api<{ total: number; items: Product[] }>('/catalog/products', {
      ...store.query,
      ...query,
      limit: String(limit),
    })) ?? { total: 0, items: [] };

  const today = await sameDay(store);
  const timed = (text: Text) => say(text).replace('{time}', today.time ?? '');

  const [occasions, tabs, flowers] = await Promise.all([
    Promise.all(
      theme.occasions.map(async (slug) => {
        const category = shop.categories.get(slug);
        if (!category) return null;
        // A few, so two occasions do not show the same photo.
        const found = await products({ category: slug }, 10);
        return found.total ? { slug, category, items: found.items } : null;
      }),
    ),
    Promise.all(
      theme.tabs.map(async (tab) => ({ ...tab, items: (await products(tab.query, 10)).items })),
    ),
    Promise.all(
      theme.flowers.map(async (tile) => {
        const category = tile.category ? shop.categories.get(tile.category) : undefined;
        if (tile.category && !category) return null;
        const found = await products(
          tile.category ? { category: tile.category } : { q: tile.q ?? '' },
          1,
        );
        const name = tile.label ? say(tile.label) : category?.name;
        const to = tile.category ? `/${tile.category}` : `/search?q=${tile.q}`;
        return found.total && name
          ? { name, to, total: found.total, image: found.items[0]?.image ?? null }
          : null;
      }),
    ),
  ]);
  const used = new Set<string>();
  const arches = occasions.flatMap((o) => {
    if (!o) return [];
    const product = o.items.find((p) => !used.has(p.id)) ?? o.items[0];
    if (product) used.add(product.id);
    const image = o.category.image ?? product?.image ?? null;
    return [{ slug: o.slug, name: o.category.name, image }];
  });
  const filled = tabs.filter((tab) => tab.items.length);
  const row = { back: say(theme.text.back), more: say(theme.text.more) };

  return (
    <div className="home">
      <Hero
        words={{
          featured: say(theme.text.featured),
          previous: say(theme.text.previous),
          next: say(theme.text.nextSlide),
          pause: say(theme.text.pause),
          play: say(theme.text.play),
          peek: say(theme.text.next),
        }}
        slides={theme.slides.map((s) => ({
          photo: s.photo,
          position: s.position,
          eyebrow: say(s.eyebrow),
          title: s.title.map(say),
          text: !today.time && s.closed ? say(s.closed) : timed(s.text),
          cta: say(s.cta),
          name: say(s.name),
          href: path(s.path),
        }))}
      />

      {arches.length > 0 && (
        <Scroller id="occh" title={say(theme.text.occasions)} track="occ" words={row}>
          {arches.map((a) => (
            <Link key={a.slug} href={path(`/${a.slug}`)}>
              <div className="arch">
                <Picture image={a.image} sizes="184px" alt="" />
              </div>
              <span>{a.name}</span>
            </Link>
          ))}
        </Scroller>
      )}

      {filled.length > 0 && (
        <section id="products" aria-labelledby="proh">
          <div className="top">
            <div>
              <h2 id="proh">{say(theme.text.loved)}</h2>
              <p>{say(theme.text.lovedSub)}</p>
            </div>
            <Link className="u" href={path('/flowers')}>
              {say(theme.text.viewAll)}
            </Link>
          </div>
          <Tabs
            label={say(theme.text.loved)}
            tabs={filled.map((tab) => ({
              label: say(tab.label),
              panel: tab.items.map((p, i) => (
                <ProductCard key={p.id} store={store} product={p} index={i} />
              )),
            }))}
          />
          <div className="more">
            <Link className="btn line" href={path('/flowers')}>
              {say(theme.text.seeAll)}
            </Link>
          </div>
        </section>
      )}

      <div className="sameday" role="region" aria-labelledby="todayh">
        <div>
          <h2 id="todayh">{say(today.time ? theme.text.todayTitle : theme.text.closedTitle)}</h2>
          <p>{today.time ? timed(theme.text.todayText) : say(theme.text.closedText)}</p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap' }}>
          {today.cutoffAt && (
            <Clock
              until={today.cutoffAt}
              label={say(theme.text.timeLeft)}
              units={[say(theme.text.hrs), say(theme.text.min), say(theme.text.sec)]}
            />
          )}
          <Link className="btn light" href={path('/flowers')}>
            {say(today.time ? theme.text.shopSameDay : theme.text.seeAll)} <Arrow />
          </Link>
        </div>
      </div>

      <section>
        <div className="banners">
          {theme.banners.map((b) => (
            <Link key={b.path} className="banner" href={path(b.path)}>
              {/* eslint-disable-next-line @next/next/no-img-element -- brand photos */}
              <img alt="" src={b.photo} loading="lazy" style={{ objectPosition: b.position }} />
              <div className="txt">
                <div>
                  <h3>{say(b.title)}</h3>
                  <p>{say(b.text)}</p>
                </div>
                <span className="go" aria-hidden>
                  <Arrow />
                </span>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {shop.newest.length > 0 && (
        <Scroller id="newh" title={say(theme.text.newArrivals)} track="rail" words={row}>
          {shop.newest.slice(0, 10).map((p, i) => (
            <ProductCard key={p.id} store={store} product={p} index={i} />
          ))}
        </Scroller>
      )}

      {flowers.some(Boolean) && (
        <section aria-labelledby="floh">
          <div className="top">
            <h2 id="floh">{say(theme.text.byFlower)}</h2>
            <Link className="u" href={path('/flowers')}>
              {say(theme.text.viewAll)}
            </Link>
          </div>
          <div className="flowers">
            {flowers.map((f) =>
              f ? (
                <Link key={f.to} href={path(f.to)}>
                  <Picture image={f.image} sizes="(max-width: 980px) 50vw, 25vw" alt="" />
                  <span>
                    {f.name} <small>{f.total}</small>
                  </span>
                </Link>
              ) : null,
            )}
          </div>
        </section>
      )}

      <section className="promise" aria-label={say(theme.text.promise)}>
        {theme.promises.map((p) => (
          <div key={p.icon}>
            <span style={{ flex: 'none' }}>{PROMISE[p.icon]}</span>
            <span>
              <b style={{ fontWeight: 500 }}>{say(p.title)}</b>
              <p>{!today.time && p.closed ? say(p.closed) : timed(p.text)}</p>
            </span>
          </div>
        ))}
      </section>
    </div>
  );
}
