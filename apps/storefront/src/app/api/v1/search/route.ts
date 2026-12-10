import { type NextRequest, NextResponse } from 'next/server';
import { api, getStore } from '@/lib/server';
import type { ProductCard } from '@/lib/types';

/**
 * Live search: the shop's products matching what the visitor has typed so far (or the newest, when
 * nothing is typed). The API does the matching; this only trims the answer for the search panel.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const q = (params.get('q') ?? '').trim().slice(0, 100);
  const lang = params.get('lang') === 'ar' ? 'ar' : 'en';
  const store = await getStore(lang).catch(() => null);
  if (!store) return NextResponse.json({ items: [], total: 0 }, { status: 404 });
  const found = await api<{ items: ProductCard[]; total: number }>('/catalog/products', {
    ...store.query,
    ...(q ? { q } : { sort: 'newest' }),
    limit: q ? '8' : '4',
  }).catch(() => null);
  const items = (found?.items ?? []).map((p) => ({
    id: p.id,
    name: p.name,
    slug: p.slug,
    from: p.price.from,
    price: `${p.price.currency} ${p.price.display.replace(/\.00$/, '')}`,
    image: p.image?.urls.thumbnail ?? null,
  }));
  return NextResponse.json(
    { items, total: found?.total ?? items.length },
    { headers: { 'Cache-Control': 'private, max-age=20' } },
  );
}
