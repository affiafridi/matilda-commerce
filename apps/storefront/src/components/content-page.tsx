import Link from 'next/link';
import { translator } from '@/i18n';
import type { Store } from '@/lib/server';
import type { Picture as Image, Section } from '@/lib/types';
import { SectionView } from './home-sections';
import { Picture } from './picture';

/** A page or blog post as the content API gives it. */
export interface ContentView {
  kind: string;
  title: string;
  slug: string | null;
  excerpt: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  publishedAt: string | null;
  authorName?: string | null;
  cover?: Image | null;
  category?: { slug: string; name: string } | null;
  sections: Section[];
}

/** A short date in the page's language, e.g. 9 December 2026. */
export const dateOf = (iso: string, language: string) =>
  new Intl.DateTimeFormat(language === 'ar' ? 'ar-AE' : 'en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(iso));

/**
 * A page staff wrote in the content editor. A page that opens with a large picture (hero) carries
 * its own heading; any other gets the title on top, like the rest of the shop.
 */
export function ContentPage({ store, page }: { store: Store; page: ContentView }) {
  const t = translator(store.language.code);
  const post = page.kind === 'BLOG_POST';
  const hero = page.sections[0]?.type === 'HERO';
  return (
    <article className={post ? 'home cms post' : 'home cms'}>
      {hero ? (
        <h1 className="vh">{page.title}</h1>
      ) : (
        <header className="cmshead">
          {post && (
            <nav className="crumb" aria-label={t('breadcrumb')}>
              <Link href={`${store.base}/blog`}>{t('journal')}</Link>
              {page.category && (
                <>
                  <span aria-hidden>/</span>
                  <span>{page.category.name}</span>
                </>
              )}
            </nav>
          )}
          <h1>{page.title}</h1>
          {page.excerpt && <p className="lead">{page.excerpt}</p>}
          {post && page.publishedAt && (
            <p className="byline">
              <time dateTime={page.publishedAt}>
                {dateOf(page.publishedAt, store.language.code)}
              </time>
              {page.authorName && <span>{t('by', { name: page.authorName })}</span>}
            </p>
          )}
        </header>
      )}
      {post && page.cover && (
        <figure className="cover">
          <Picture image={page.cover} sizes="(max-width: 980px) 100vw, 900px" eager alt="" />
        </figure>
      )}
      {page.sections.map((section, i) => (
        <SectionView key={i} store={store} section={section} first={i === 0} />
      ))}
    </article>
  );
}
