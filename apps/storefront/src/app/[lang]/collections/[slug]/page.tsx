import type { Metadata } from 'next';
import { Listing, type SearchParams } from '@/components/listing';
import { metadataOf, missing, seoMeta, JsonLd } from '@/lib/seo';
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
  if (!found) await missing();
  return { store, shop, found: found! };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { store, found } = await find(props);
  return metadataOf(await seoMeta(store, 'COLLECTION', found.slug), { title: found.name });
}

export default async function Page(props: Props) {
  const { store, shop, found } = await find(props);
  const meta = await seoMeta(store, 'COLLECTION', found.slug);
  return (
    <>
      <JsonLd data={meta?.structuredData} />
      <Listing
        store={store}
        shop={shop}
        scope={{ collection: found.slug }}
        title={found.name}
        search={await props.searchParams}
      />
    </>
  );
}
