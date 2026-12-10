import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound, permanentRedirect, redirect } from 'next/navigation';
import { cache } from 'react';
import { api, type Store } from './server';

export interface SeoMeta {
  language: string;
  type: string;
  title: string;
  description: string | null;
  canonical: string;
  robots: { index: boolean; follow: boolean };
  alternates: Array<{ hreflang: string; url: string }>;
  openGraph: {
    type: string;
    siteName: string;
    locale: string;
    title: string;
    description: string | null;
    url: string;
    image: { url: string; alt: string; width: number | null; height: number | null } | null;
  };
  structuredData: Array<Record<string, unknown>>;
}

const API = `${(process.env.API_INTERNAL_URL?.trim() || 'http://localhost:4000').replace(/\/+$/, '')}/api/v1`;

/** Title, canonical address, language links, social data and structured data of one page. */
export const seoMeta = cache(
  (
    store: Store,
    type: 'HOME' | 'PRODUCT' | 'CATEGORY' | 'COLLECTION' | 'PAGE' | 'BLOG_POST',
    slug?: string,
  ) => api<SeoMeta>('/seo/meta', { ...store.query, type, ...(slug && { slug }) }),
);

/**
 * Next.js metadata from the page's SEO data. Until the site is switched on for search engines
 * (STOREFRONT_INDEXABLE), every page stays out of the index, as in the layout.
 */
export function metadataOf(meta: SeoMeta | null, fallback: Metadata): Metadata {
  if (!meta) return fallback;
  const indexable = process.env.STOREFRONT_INDEXABLE === 'true';
  const { openGraph: og } = meta;
  // Until a description is written in the SEO settings, the page's own words stand in.
  const description =
    meta.description ?? (typeof fallback.description === 'string' ? fallback.description : null);
  return {
    title: { absolute: meta.title },
    description: description ?? undefined,
    alternates: {
      canonical: meta.canonical,
      languages: Object.fromEntries(meta.alternates.map((a) => [a.hreflang, a.url])),
    },
    robots: indexable ? meta.robots : { index: false, follow: false },
    openGraph: {
      type: og.type === 'article' ? 'article' : 'website',
      siteName: og.siteName,
      locale: og.locale,
      title: og.title,
      description: og.description ?? description ?? undefined,
      url: og.url,
      images: og.image
        ? [
            {
              url: og.image.url,
              alt: og.image.alt,
              ...(og.image.width && { width: og.image.width }),
              ...(og.image.height && { height: og.image.height }),
            },
          ]
        : undefined,
    },
    twitter: {
      card: og.image ? 'summary_large_image' : 'summary',
      title: og.title,
      description: og.description ?? description ?? undefined,
      images: og.image ? [og.image.url] : undefined,
    },
  };
}

/** Structured data for search engines; `<` is escaped so a name can never close the script. */
export function JsonLd({ data }: { data: SeoMeta['structuredData'] | undefined }) {
  return (data ?? []).map((item, i) => (
    <script
      key={i}
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(item).replace(/</g, '\\u003c') }}
    />
  ));
}

/**
 * An address with nothing to show: where staff sent it (a redirect), or the shop's "not found",
 * which is also noted so staff can see what visitors look for. Once per request.
 */
export const missing = cache(async (): Promise<never> => {
  const list = await headers();
  const path = list.get('x-matilda-path') ?? '';
  if (path.startsWith('/')) {
    const common = {
      'X-Forwarded-Host': list.get('host') ?? '',
      'X-Matilda-Proxy-Secret': process.env.TRUSTED_PROXY_SECRET ?? '',
    };
    const query = new URLSearchParams({ path });
    const moved = await fetch(`${API}/seo/redirect?${query}`, {
      headers: { Accept: 'application/json', ...common },
      cache: 'no-store',
    })
      .then((r) =>
        r.ok ? (r.json() as Promise<{ redirect: { to: string; status: number } | null }>) : null,
      )
      .catch(() => null);
    if (moved?.redirect) {
      if (moved.redirect.status === 301) permanentRedirect(moved.redirect.to);
      redirect(moved.redirect.to);
    }
    void fetch(`${API}/seo/not-found`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...common },
      body: JSON.stringify({ path, referrer: list.get('referer') }),
      cache: 'no-store',
    }).catch(() => undefined);
  }
  notFound();
});
