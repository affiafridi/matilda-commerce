import type { Metadata } from 'next';
import Link from 'next/link';
import { dateOf } from '@/components/content-page';
import { Picture } from '@/components/picture';
import { translator } from '@/i18n';
import { JsonLd, missing, seoMeta } from '@/lib/seo';
import { api, getStore, type Store } from '@/lib/server';
import type { Picture as Image } from '@/lib/types';

type Props = {
  params: Promise<{ lang: string }>;
  searchParams: Promise<{ page?: string | string[]; category?: string | string[] }>;
};

interface Post {
  slug: string;
  title: string;
  excerpt: string | null;
  publishedAt: string;
  cover: Image | null;
  category: { slug: string; name: string } | null;
}
interface Category {
  slug: string;
  name: string;
}

const LIMIT = 12;
const first = (value: string | string[] | undefined) => [value].flat()[0];

/** Which list is asked for: a page number and, optionally, one category. */
async function listOf(props: Props) {
  const store = await getStore((await props.params).lang);
  const sp = await props.searchParams;
  const page = Math.max(1, Math.floor(Number(first(sp.page))) || 1);
  const slug = first(sp.category)?.trim() || null;
  const categories =
    (await api<{ categories: Category[] }>('/content/blog-categories', store.query))?.categories ??
    [];
  const category = slug ? categories.find((c) => c.slug === slug) : null;
  if (slug && !category) await missing();
  return { store, page, category: category ?? null, categories };
}

/** The list's own address: the journal, then its category and page, in that order. */
function addressOf(store: Pick<Store, 'base'>, category: string | null, page: number) {
  const query = new URLSearchParams();
  if (category) query.set('category', category);
  if (page > 1) query.set('page', String(page));
  const q = query.toString();
  return `${store.base}/blog${q ? `?${q}` : ''}`;
}

/** The site's origin as the SEO settings know it (the journal has no SEO record of its own). */
async function originOf(store: Store) {
  const home = await seoMeta(store, 'HOME');
  return home ? { origin: new URL(home.canonical).origin, home } : null;
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { store, page, category } = await listOf(props);
  const t = translator(store.language.code);
  const site = await originOf(store);
  const indexable = process.env.STOREFRONT_INDEXABLE === 'true';
  const title = category ? `${category.name} | ${t('journal')}` : t('journal');
  const description = t('journalLead');
  const url = site ? `${site.origin}${addressOf(store, category?.slug ?? null, page)}` : undefined;
  return {
    title,
    description,
    alternates: site
      ? {
          canonical: url,
          // Category names differ by language, so only the whole journal has language twins.
          // Same language codes as every other page: the home page's, with the journal after them.
          languages: category
            ? undefined
            : Object.fromEntries(
                site.home.alternates.map((a) => [
                  a.hreflang,
                  `${a.url.replace(/\/$/, '')}${addressOf({ base: '' }, null, page)}`,
                ]),
              ),
        }
      : undefined,
    openGraph: site
      ? {
          type: 'website',
          siteName: site.home.openGraph.siteName,
          locale: site.home.openGraph.locale,
          title,
          description,
          url,
          images: site.home.openGraph.image ? [{ url: site.home.openGraph.image.url }] : undefined,
        }
      : undefined,
    twitter: { card: 'summary', title, description },
    robots: indexable ? undefined : { index: false, follow: false },
  };
}

export default async function Page(props: Props) {
  const { store, page, category, categories } = await listOf(props);
  const t = translator(store.language.code);
  const found = await api<{ items: Post[]; total: number }>('/content/blog', {
    ...store.query,
    page: String(page),
    limit: String(LIMIT),
    ...(category && { category: category.slug }),
  });
  const posts = found?.items ?? [];
  const last = Math.max(1, Math.ceil((found?.total ?? 0) / LIMIT));
  if (page > last) await missing();
  const to = (n: number) => addressOf(store, category?.slug ?? null, n);

  const site = await originOf(store);
  const data = site
    ? [
        {
          '@context': 'https://schema.org',
          '@type': 'Blog',
          name: t('journal'),
          description: t('journalLead'),
          url: `${site.origin}${addressOf(store, category?.slug ?? null, page)}`,
          inLanguage: store.language.code,
          blogPost: posts.map((p) => ({
            '@type': 'BlogPosting',
            headline: p.title,
            url: `${site.origin}${store.base}/blog/${encodeURIComponent(p.slug)}`,
            datePublished: p.publishedAt,
            ...(p.cover && { image: p.cover.urls.large ?? p.cover.urls.medium }),
          })),
        },
        {
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: [
            { name: store.brand.name, url: `${site.origin}${store.base || '/'}` },
            { name: t('journal'), url: `${site.origin}${store.base}/blog` },
            ...(category
              ? [
                  {
                    name: category.name,
                    url: `${site.origin}${addressOf(store, category.slug, 1)}`,
                  },
                ]
              : []),
          ].map((item, i) => ({ '@type': 'ListItem', position: i + 1, ...item, item: item.url })),
        },
      ]
    : [];

  return (
    <div className="home cms journal">
      <JsonLd data={data} />
      <header className="cmshead">
        <h1>{category ? category.name : t('journal')}</h1>
        <p className="lead">{t('journalLead')}</p>
      </header>
      {categories.length > 0 && (
        <nav className="topics" aria-label={t('journalTopics')}>
          <Link href={addressOf(store, null, 1)} aria-current={category ? undefined : 'page'}>
            {t('allPosts')}
          </Link>
          {categories.map((c) => (
            <Link
              key={c.slug}
              href={addressOf(store, c.slug, 1)}
              aria-current={category?.slug === c.slug ? 'page' : undefined}
            >
              {c.name}
            </Link>
          ))}
        </nav>
      )}
      <section>
        {posts.length ? (
          <ul className="posts">
            {posts.map((p) => (
              <li key={p.slug}>
                <Link href={`${store.base}/blog/${encodeURIComponent(p.slug)}`}>
                  {p.cover && (
                    <figure>
                      <Picture image={p.cover} sizes="(max-width: 760px) 100vw, 33vw" alt="" />
                    </figure>
                  )}
                  <p className="meta">
                    {p.category && <span>{p.category.name}</span>}
                    <time dateTime={p.publishedAt}>
                      {dateOf(p.publishedAt, store.language.code)}
                    </time>
                  </p>
                  <h2>{p.title}</h2>
                  {p.excerpt && <p className="excerpt">{p.excerpt}</p>}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">{t('noPosts')}</p>
        )}
        {last > 1 && (
          <nav className="pager" aria-label={t('journal')}>
            {page > 1 ? (
              <Link className="u" href={to(page - 1)} rel="prev">
                {t('newer')}
              </Link>
            ) : (
              <span />
            )}
            <span>
              {page} / {last}
            </span>
            {page < last ? (
              <Link className="u" href={to(page + 1)} rel="next">
                {t('older')}
              </Link>
            ) : (
              <span />
            )}
          </nav>
        )}
      </section>
    </div>
  );
}
