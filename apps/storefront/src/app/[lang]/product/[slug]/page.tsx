import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { BuyBox } from '@/components/buy-box';
import { Gallery } from '@/components/gallery';
import { ReviewForm } from '@/components/review-form';
import { RatingLine, ReviewsSection, type ReviewList } from '@/components/reviews';
import { ProductCard } from '@/components/product-card';
import { Scroller } from '@/components/rows';
import { href } from '@/lib/navigation';
import { JsonLd, metadataOf, missing, seoMeta } from '@/lib/seo';
import { api, getStore } from '@/lib/server';
import { loadShop } from '@/lib/shop';
import type { ProductCard as Card, ProductDetail } from '@/lib/types';
import { buyWords, checkoutWords } from '@/lib/words';
import { themeOf } from '@/themes';
import '@/styles/product.css';

type Props = { params: Promise<{ lang: string; slug: string }> };

const TRUST = {
  hand: (
    <>
      <circle cx="12" cy="9" r="2" />
      <path d="M12 7a3 3 0 1 1 3-1 3 3 0 1 1-1 5 3 3 0 1 1-4 0 3 3 0 1 1-1-5 3 3 0 1 1 3 1M12 13v8M12 18c-2 0-4-1-4-3 2 0 4 1 4 3" />
    </>
  ),
  drivers: (
    <>
      <path d="M3 6h11v10H3zM14 9h4l3 3v4h-7z" />
      <circle cx="7" cy="17.5" r="1.6" />
      <circle cx="17" cy="17.5" r="1.6" />
    </>
  ),
  safe: <path d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3" />,
};

async function find(params: Props['params']) {
  const { lang, slug } = await params;
  const store = await getStore(lang);
  const product = await api<ProductDetail>(
    `/catalog/products/${encodeURIComponent(decodeURIComponent(slug))}`,
    store.query,
  );
  if (!product) await missing();
  return { store, product: product! };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { store, product } = await find(params);
  return metadataOf(await seoMeta(store, 'PRODUCT', product.slug), {
    title: product.seoTitle ?? product.name,
    description: product.seoDescription ?? product.shortDescription ?? undefined,
  });
}

export default async function ProductPage({ params }: Props) {
  const { store, product } = await find(params);
  const { theme, say } = themeOf(store);
  const words = buyWords(store);
  if (!theme || !words) notFound();
  const word = (key: keyof typeof theme.text) => say(theme.text[key]);
  const shop = await loadShop(store);
  const checkout = checkoutWords(store);
  const areas = await api<{
    items: Array<{ id: string; code: string; name: string; deliverable: boolean }>;
  }>('/delivery/areas', store.query);
  const cities = (areas?.items ?? []).filter((a) => a.deliverable);
  const delivery =
    checkout && cities.length
      ? { timeZone: store.market.timezone, cities, words: checkout }
      : undefined;
  const category = theme.flowerKinds.find((k) => product.categories.some((c) => c.slug === k));
  const kind = category ? shop.categories.get(category) : undefined;
  const colour = product.attributes.find((a) => a.key === 'colour')?.values[0]?.key;
  const like = await api<{ items: Card[] }>('/catalog/products', {
    ...store.query,
    ...(colour ? { attr: `colour:${colour}` } : category ? { category } : {}),
    limit: '11',
  });
  const also = (like?.items ?? []).filter((p) => p.id !== product.id).slice(0, 10);
  const images = product.images.length ? product.images : product.image ? [product.image] : [];
  const description = [...new Set([product.description, product.shortDescription].filter(Boolean))];
  const reviewsOn = store.features.reviews !== false;
  const reviews = (reviewsOn
    ? await api<ReviewList>(`/catalog/products/${product.id}/reviews`)
    : null) ?? {
    count: 0,
    average: null,
    distribution: [],
    items: [],
  };
  const reviewWords = {
    reviews: word('reviews'),
    noReviews: word('noReviews'),
    reviewCount: word('reviewCount'),
    outOf: word('outOf'),
    star: word('star'),
  };

  const meta = await seoMeta(store, 'PRODUCT', product.slug);
  return (
    <>
      <JsonLd data={meta?.structuredData} />
      <div className="pd">
        <nav className="crumb" aria-label={word('breadcrumb')}>
          <Link href={store.home}>{word('home')}</Link>
          {kind && (
            <>
              <span aria-hidden>/</span>
              <Link href={href(store.base, { kind: 'CATEGORY', slug: kind.slug })}>
                {kind.name}
              </Link>
            </>
          )}
        </nav>
        <Gallery
          name={product.name}
          images={images}
          words={{ photos: word('photos'), photo: word('photo') }}
        />
        <div className="buy">
          <h1>{product.name}</h1>
          {reviewsOn && <RatingLine summary={reviews} words={reviewWords} />}
          <BuyBox
            key={product.id}
            product={product}
            shop={{ market: store.market.code, language: store.language.code }}
            vat={word('vat')}
            words={words}
            delivery={delivery}
          />
          <div className="trust">
            <ul>
              {theme.trust.map((item) => (
                <li key={item.icon}>
                  <svg
                    viewBox="0 0 24 24"
                    aria-hidden
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    {TRUST[item.icon as keyof typeof TRUST]}
                  </svg>
                  <b>{say(item.title)}</b>
                  <span>{say(item.text)}</span>
                </li>
              ))}
            </ul>
            <div className="paysum">
              {theme.payments.map(([file, name]) => (
                <span key={file}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- small logos */}
                  <img src={`/brands/${store.brand.themeKey}/pay/${file}`} alt={name} />
                </span>
              ))}
            </div>
          </div>
          {description.length > 0 && (
            <div className="acc">
              <details open>
                <summary>{word('details')}</summary>
                <div>
                  {/* Descriptions are plain text; any markup in them is shown, never run. */}
                  {description.map((text) => (
                    <p key={text} dir="auto">
                      {text}
                    </p>
                  ))}
                </div>
              </details>
            </div>
          )}
        </div>
      </div>
      {reviewsOn && (
        <ReviewsSection
          list={reviews}
          words={reviewWords}
          locale={store.language.code === 'ar' ? 'ar-AE' : 'en-GB'}
          form={
            <ReviewForm
              productId={product.id}
              market={store.market.code}
              language={store.language.code}
              account={`${store.base}/account`}
              words={{
                writeReview: word('writeReview'),
                yourRating: word('yourRating'),
                reviewTitle: word('reviewTitle'),
                reviewText: word('reviewText'),
                sendReview: word('sendReview'),
                reviewThanks: word('reviewThanks'),
                reviewPending: word('reviewPending'),
                reviewRejected: word('reviewRejected'),
                reviewOnlyBuyers: word('reviewOnlyBuyers'),
                reviewSignIn: word('reviewSignIn'),
                reviewFailed: word('reviewFailed'),
                star: word('star'),
              }}
            />
          }
        />
      )}
      {also.length > 0 && (
        <div className="home">
          <div className="band">
            <Scroller
              id="alsoh"
              title={word('alsoLike')}
              track="rail"
              words={{ back: word('back'), more: word('more') }}
            >
              {also.map((p, i) => (
                <ProductCard key={p.id} store={store} product={p} index={i} />
              ))}
            </Scroller>
          </div>
        </div>
      )}
    </>
  );
}
