import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { api, type Store } from './server';
import type { ProductCard } from './types';

const API = `${(process.env.API_INTERNAL_URL?.trim() || 'http://localhost:4000').replace(/\/+$/, '')}/api/v1`;

export interface Customer {
  id: string;
  email: string;
  emailVerifiedAt: string | null;
  phone: string | null;
  fullName: string;
  preferredLanguage: string | null;
  marketingConsent: boolean;
}

/** The parts of an order the account area shows (the API's customer view). */
export interface AccountOrder {
  id: string;
  number: string;
  status: string;
  paymentStatus: string;
  fulfillmentStatus: string;
  recipientName: string;
  deliveryAddress: { line1?: string; city?: string; areaId?: string } | null;
  delivery: { date: string | null; start: string | null; end: string | null };
  giftMessage: string | null;
  instructions: string | null;
  totals: {
    currency: string;
    subtotalMinor: number;
    discountMinor: number;
    deliveryFeeMinor: number;
    taxMinor: number;
    taxInclusive: boolean;
    totalMinor: number;
    paidMinor: number;
  };
  lines: Array<{
    productId: string | null;
    name: Record<string, string>;
    quantity: number;
    totalMinor: number;
    options: Array<{ label?: string; valueLabel?: string }> | null;
  }>;
}

export interface OrderRow {
  id: string;
  number: string;
  status: string;
  fulfillmentStatus: string;
  deliveryDate: string | null;
  totalMinor: number;
  currency: string;
  lines: Array<{ productId: string | null; name: Record<string, string>; quantity: number }>;
}

/**
 * Reads something private to the signed-in customer, with the visitor's own cookie. Never cached.
 * Null means signed out (or nothing there).
 */
export async function customerApi<T>(path: string, query: Record<string, string> = {}) {
  const [h, jar] = await Promise.all([headers(), cookies()]);
  const search = new URLSearchParams(query).toString();
  const res = await fetch(`${API}${path}${search ? `?${search}` : ''}`, {
    headers: {
      Accept: 'application/json',
      Cookie: jar
        .getAll()
        .map((c) => `${c.name}=${c.value}`)
        .join('; '),
      'X-Forwarded-Host': h.get('host') ?? '',
      'X-Matilda-Proxy-Secret': process.env.TRUSTED_PROXY_SECRET ?? '',
    },
    cache: 'no-store',
  });
  if (res.status === 401 || res.status === 404) return null;
  if (!res.ok) throw new Error(`API ${res.status} for ${path}`);
  return (await res.json()) as T;
}

/** Whether the visitor's cart holds nothing, so a page can draw that from the start. */
export async function cartIsEmpty(market: string) {
  const found = await customerApi<{ cart: { lines: unknown[] } | null }>('/cart', { market });
  return !found?.cart?.lines.length;
}

/** The signed-in customer, or null. Asked once per page. */
export const getCustomer = cache(() => customerApi<Customer>('/customer/me'));

/** For the pages that need a signed-in customer: anyone else goes to the sign-in screen. */
export async function requireCustomer(store: Store): Promise<Customer> {
  const customer = await getCustomer();
  if (!customer) redirect(`${store.base}/account`);
  return customer;
}

/** The photographs of these products, by product id (products no longer live have none). */
export async function productPictures(store: Store, ids: Array<string | null>) {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))].slice(0, 50);
  const pictures = new Map<string, ProductCard['image']>();
  if (!wanted.length) return pictures;
  const found = await api<{ items: ProductCard[] }>('/catalog/products', {
    ...store.query,
    ids: wanted.join(','),
    limit: String(wanted.length),
  });
  for (const card of found?.items ?? []) pictures.set(card.id, card.image);
  return pictures;
}
