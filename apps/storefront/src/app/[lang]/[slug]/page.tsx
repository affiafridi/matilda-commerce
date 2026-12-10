import type { Metadata } from 'next';
import { Listing, type SearchParams } from '@/components/listing';
import { ContentPage, type ContentView } from '@/components/content-page';
import { JsonLd, metadataOf, missing, seoMeta } from '@/lib/seo';
import { api, getStore } from '@/lib/server';
import { loadShop } from '@/lib/shop';

type Props = {
  params: Promise<{ lang: string; slug: string }>;
  searchParams: Promise<SearchParams>;
};

/** An address directly under the language is a category, or else a page staff published. */
async function find({ params }: Pick<Props, 'params'>) {
  const { lang, slug: raw } = await params;
  const slug = decodeURIComponent(raw);
  const store = await getStore(lang);
  const shop = await loadShop(store);
  const category = shop.categories.get(slug);
  if (category) return { store, shop, slug, category, page: null };
  const page = await api<ContentView>(`/content/pages/${encodeURIComponent(slug)}`, store.query);
  if (!page) await missing();
  return { store, shop, slug, category: null, page: page! };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { store, slug, category, page } = await find(props);
  if (category) {
    return metadataOf(await seoMeta(store, 'CATEGORY', category.slug), { title: category.name });
  }
  return metadataOf(await seoMeta(store, 'PAGE', slug), {
    title: page!.seoTitle ?? page!.title,
    description: page!.seoDescription ?? undefined,
  });
}

export default async function Page(props: Props) {
  const { store, shop, slug, category, page } = await find(props);
  if (!category) {
    const meta = await seoMeta(store, 'PAGE', slug);
    return (
      <>
        <JsonLd data={meta?.structuredData} />
        <ContentPage store={store} page={page!} />
      </>
    );
  }
  const meta = await seoMeta(store, 'CATEGORY', category.slug);
  return (
    <>
      <JsonLd data={meta?.structuredData} />
      <Listing
        store={store}
        shop={shop}
        scope={{ category: category.slug }}
        title={category.name}
        search={await props.searchParams}
      />
    </>
  );
}
