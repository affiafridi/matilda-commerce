import type { Metadata } from 'next';
import { Listing, type SearchParams } from '@/components/listing';
import { getStore } from '@/lib/server';
import { loadShop } from '@/lib/shop';
import { themeOf } from '@/themes';

type Props = {
  params: Promise<{ lang: string }>;
  searchParams: Promise<SearchParams>;
};

export const metadata: Metadata = { robots: { index: false, follow: true } };

export default async function Page({ params, searchParams }: Props) {
  const { lang } = await params;
  const store = await getStore(lang);
  const { theme, say } = themeOf(store);
  const search = await searchParams;
  const q = [search.q].flat()[0]?.trim().slice(0, 100);
  const all = theme ? say(theme.text.allBouquets) : store.brand.name;
  return (
    <Listing
      store={store}
      shop={await loadShop(store)}
      scope={q ? { q } : {}}
      title={q ? `“${q}”` : all}
      search={search}
    />
  );
}
