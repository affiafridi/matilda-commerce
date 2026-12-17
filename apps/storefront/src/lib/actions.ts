'use server';

import { api, getStore } from './server';
import type { ProductDetail } from './types';

/** What a card's size window needs; read only when the visitor opens it. */
export async function quickProduct(language: string, slug: string): Promise<ProductDetail | null> {
  if (!/^[a-z]{2}$/.test(language) || slug.length > 160) return null;
  const store = await getStore(language);
  return api<ProductDetail>(`/catalog/products/${encodeURIComponent(slug)}`, store.query);
}
