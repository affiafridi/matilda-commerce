import Link from 'next/link';
import type { ReactNode } from 'react';
import { translator } from '@/i18n';
import { href } from '@/lib/navigation';
import type { Store } from '@/lib/server';
import type { Banner, Picture as PictureData, PublicLink, Section } from '@/lib/types';
import { Arrow } from './icons';
import { Picture } from './picture';
import { ProductCard } from './product-card';

/** A link when the target can be opened, otherwise just the content. */
function Maybe({
  store,
  link,
  className,
  children,
}: {
  store: Store;
  link: PublicLink | null;
  className: string;
  children: ReactNode;
}) {
  return link ? (
    <Link className={className} href={href(store.base, link)}>
      {children}
    </Link>
  ) : (
    <div className={className}>{children}</div>
  );
}

function BannerCard({ store, banner }: { store: Store; banner: Banner }) {
  return (
    <Maybe store={store} link={banner.link} className="banner">
      <figure>
        <Picture image={banner.image} sizes="(max-width: 980px) 100vw, 50vw" />
      </figure>
      {(banner.heading || banner.subheading) && (
        <div className="txt">
          <div>
            {banner.heading && <h2>{banner.heading}</h2>}
            {banner.subheading && <p>{banner.subheading}</p>}
          </div>
          {banner.link && (
            <span className="go">
              <Arrow />
              <span className="vh">{banner.linkLabel}</span>
            </span>
          )}
        </div>
      )}
    </Maybe>
  );
}

export function CategoryTiles({
  store,
  heading,
  tiles,
}: {
  store: Store;
  heading: string | null;
  tiles: Array<{ slug: string; name: string; image: PictureData | null }>;
}) {
  return (
    <section className="sect">
      {heading && (
        <div className="top">
          <h2>{heading}</h2>
        </div>
      )}
      <div className="cats">
        {tiles.map((c) => (
          <Link key={c.slug} href={href(store.base, { kind: 'CATEGORY', slug: c.slug })}>
            <figure>
              <Picture image={c.image} sizes="(max-width: 980px) 45vw, 20vw" alt="" />
            </figure>
            {c.name}
          </Link>
        ))}
      </div>
    </section>
  );
}

export function SectionView({
  store,
  section,
  first,
}: {
  store: Store;
  section: Section;
  first: boolean;
}) {
  const t = translator(store.language.code);
  switch (section.type) {
    case 'HERO':
      return (
        <Maybe store={store} link={section.link} className="hero">
          <Picture image={section.image} sizes="100vw" eager={first} />
          <span className="copy">
            <span className="h">{section.heading}</span>
            {section.subheading && <span>{section.subheading}</span>}
          </span>
        </Maybe>
      );
    case 'BANNER_ROW':
      return (
        <div className="banners">
          {section.banners.map((b) => (
            <BannerCard key={b.id} store={store} banner={b} />
          ))}
        </div>
      );
    case 'PRODUCT_RAIL':
      return (
        <section className="sect">
          <div className="top">
            <h2>{section.heading}</h2>
          </div>
          <div className="grid three">
            {section.products.map((p) => (
              <ProductCard key={p.id} store={store} product={p} />
            ))}
          </div>
        </section>
      );
    case 'CATEGORY_TILES':
      return <CategoryTiles store={store} heading={section.heading} tiles={section.categories} />;
    case 'TEXT':
      // Sanitized by the API: only listed blocks and safe links.
      return <div className="sect prose" dangerouslySetInnerHTML={{ __html: section.html }} />;
    case 'FAQ':
      return (
        <section className="sect prose">
          <h2>{section.heading ?? t('faq')}</h2>
          {section.items.map((item) => (
            <details key={item.question}>
              <summary>{item.question}</summary>
              <p>{item.answer}</p>
            </details>
          ))}
        </section>
      );
  }
}
