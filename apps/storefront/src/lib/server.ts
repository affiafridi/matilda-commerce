import type { StorefrontContext } from '@matilda/types';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { cache } from 'react';

const API = `${(process.env.API_INTERNAL_URL?.trim() || 'http://localhost:4000').replace(/\/+$/, '')}/api/v1`;

/**
 * A page asks for many things at once; only a few go to the API at a time, so one visitor cannot
 * use up its database connections.
 */
let running = 0;
const waiting: Array<() => void> = [];
async function inTurn<T>(task: () => Promise<T>): Promise<T> {
  if (running >= 6) await new Promise<void>((resolve) => waiting.push(resolve));
  else running += 1;
  try {
    return await task();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running -= 1;
  }
}

/**
 * Reads public data for the hostname the visitor used; the API picks the brand from it. The
 * hostname and the query are part of the cache key, so brands, markets and languages never mix.
 * Server components only. Returns null when there is nothing at that address.
 */
export async function api<T>(
  path: string,
  query: Record<string, string> | URLSearchParams = {},
): Promise<T | null> {
  const host = (await headers()).get('host') ?? '';
  const search = new URLSearchParams(query).toString();
  const res = await inTurn(() =>
    fetch(`${API}${path}${search ? `?${search}` : ''}`, {
      headers: {
        Accept: 'application/json',
        'X-Forwarded-Host': host,
        'X-Matilda-Proxy-Secret': process.env.TRUSTED_PROXY_SECRET ?? '',
      },
      next: { revalidate: 30 },
    }),
  );
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`API ${res.status} for ${path}`);
  return (await res.json()) as T;
}

export const getContext = cache(() => api<StorefrontContext>('/storefront/context'));

/**
 * The shop in a language; English has no prefix, others are under /{language}. The domain decides the country; the address never does. Anything the
 * brand does not offer is "not found".
 */
export const getStore = cache(async (lang: string) => {
  const context = await getContext();
  const market = context && (context.market ?? context.markets[0]);
  const language = market?.languages.find((l) => l.code === lang);
  if (!context || !market || !language) notFound();
  return {
    brand: context.brand,
    /** Features Super Admin has switched off are false; anything not listed is on. */
    features: context.features ?? {},
    market,
    language,
    // What links start with, and the home page itself.
    base: language.code === 'en' ? '' : `/${language.code}`,
    home: language.code === 'en' ? '/' : `/${language.code}`,
    query: { language: language.code, market: market.code },
  };
});

export type Store = Awaited<ReturnType<typeof getStore>>;
