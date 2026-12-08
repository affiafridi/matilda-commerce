import type { StorefrontContext } from '@matilda/types';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { cache } from 'react';

const API = `${(process.env.API_INTERNAL_URL?.trim() || 'http://localhost:4000').replace(/\/+$/, '')}/api/v1`;

/**
 * Reads public data for the hostname the visitor used; the API picks the brand from it. The
 * hostname and the query are part of the cache key, so brands, markets and languages never mix.
 * Server components only. Returns null when there is nothing at that address.
 */
export async function api<T>(path: string, query: Record<string, string> = {}): Promise<T | null> {
  const host = (await headers()).get('host') ?? '';
  const search = new URLSearchParams(query).toString();
  const res = await fetch(`${API}${path}${search ? `?${search}` : ''}`, {
    headers: {
      Accept: 'application/json',
      'X-Forwarded-Host': host,
      'X-Matilda-Proxy-Secret': process.env.TRUSTED_PROXY_SECRET ?? '',
    },
    next: { revalidate: 30 },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`API ${res.status} for ${path}`);
  return (await res.json()) as T;
}

export const getContext = cache(() => api<StorefrontContext>('/storefront/context'));

/** The shop at /{country}/{language}; anything the brand does not offer is "not found". */
export const getStore = cache(async (country: string, lang: string) => {
  const context = await getContext();
  const market =
    context && [context.market, ...context.markets].find((m) => m && m.code === country);
  const language = market?.languages.find((l) => l.code === lang);
  if (!context || !market || !language) notFound();
  return {
    brand: context.brand,
    market,
    language,
    base: `/${market.code}/${language.code}`,
    query: { language: language.code, market: market.code },
  };
});

export type Store = Awaited<ReturnType<typeof getStore>>;
