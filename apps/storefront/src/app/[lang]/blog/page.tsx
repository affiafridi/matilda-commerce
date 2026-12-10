import type { Metadata } from 'next';
import Link from 'next/link';
import { dateOf } from '@/components/content-page';
import { Picture } from '@/components/picture';
import { translator } from '@/i18n';
import { missing, seoMeta } from '@/lib/seo';
import { api, getStore } from '@/lib/server';
import type { Picture as Image } from '@/lib/types';

type Props = {
  params: Promise<{ lang: string }>;
  searchParams: Promise<{ page?: string | string[] }>;
};

interface Post {
  slug: string;
  title: string;
  excerpt: string | null;
  publishedAt: string;
  cover: Image | null;
  category: { slug: string; name: string } | null;
}

const LIMIT = 12;

const pageOf = async (searchParams: Props['searchParams']) =>
  Math.max(1, Math.floor(Number([(await searchParams).page].flat()[0])) || 1);

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const store = await getStore((await params).lang);
  const t = translator(store.language.code);
  // The journal has no SEO record of its own: its address hangs off the home page's.
  const home = await seoMeta(store, 'HOME');
  const origin = home ? new URL(home.canonical).origin : null;
  const indexable = process.env.STOREFRONT_INDEXABLE === 'true';
  const page = await pageOf(searchParams);
  return {
    title: t('journal'),
    description: t('journalLead'),
    alternates: origin
      ? {
          canonical: `${origin}${store.base}/blog${page > 1 ? `?page=${page}` : ''}`,
          languages: Object.fromEntries(
            store.market.languages.map((l) => [
              l.code,
              `${origin}${l.code === 'en' ? '' : `/${l.code}`}/blog${page > 1 ? `?page=${page}` : ''}`,
            ]),
          ),
        }
      : undefined,
    robots: indexable ? undefined : { index: false, follow: false },
  };
}

export default async function Page({ params, searchParams }: Props) {
  const store = await getStore((await params).lang);
  const t = translator(store.language.code);
  const page = await pageOf(searchParams);
  const found = await api<{ items: Post[]; total: number }>('/content/blog', {
    ...store.query,
    page: String(page),
    limit: String(LIMIT),
  });
  const posts = found?.items ?? [];
  const last = Math.max(1, Math.ceil((found?.total ?? 0) / LIMIT));
  if (page > last) await missing();
  const to = (n: number) => `${store.base}/blog${n > 1 ? `?page=${n}` : ''}`;
  return (
    <div className="home cms journal">
      <header className="cmshead">
        <h1>{t('journal')}</h1>
        <p className="lead">{t('journalLead')}</p>
      </header>
      <section>
        {posts.length ? (
          <ul className="posts">
            {posts.map((p) => (
              <li key={p.slug}>
                <Link href={`${store.base}/blog/${encodeURIComponent(p.slug)}`}>
                  <figure>
                    {p.cover && (
                      <Picture image={p.cover} sizes="(max-width: 760px) 100vw, 33vw" alt="" />
                    )}
                  </figure>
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
              <Link className="u" href={to(page - 1)}>
                {t('newer')}
              </Link>
            ) : (
              <span />
            )}
            <span>
              {page} / {last}
            </span>
            {page < last ? (
              <Link className="u" href={to(page + 1)}>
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
