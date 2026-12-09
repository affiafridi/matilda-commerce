import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Listing, type SearchParams } from '@/components/listing';
import { getStore } from '@/lib/server';
import { loadShop } from '@/lib/shop';

type Props = {
  params: Promise<{ lang: string; slug: string }>;
  searchParams: Promise<SearchParams>;
};

async function find({ params }: Pick<Props, 'params'>) {
  const { lang, slug } = await params;
  const store = await getStore(lang);
  const shop = await loadShop(store);
  const found = shop.collections.get(decodeURIComponent(slug));
  if (!found) notFound();
  return { store, shop, found };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  return { title: (await find(props)).found.name };
}

export default async function Page(props: Props) {
  const { store, shop, found } = await find(props);
  return (
    <Listing
      store={store}
      shop={shop}
      scope={{ collection: found.slug }}
      title={found.name}
      search={await props.searchParams}
    />
  );
}
