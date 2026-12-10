import type { Metadata } from 'next';
import { Listing, type SearchParams } from '@/components/listing';
import { SectionView } from '@/components/home-sections';
import { JsonLd, metadataOf, missing, seoMeta } from '@/lib/seo';
import { api, getStore } from '@/lib/server';
import { loadShop } from '@/lib/shop';
import type { Section } from '@/lib/types';

type Props = {
  params: Promise<{ lang: string; slug: string }>;
  searchParams: Promise<SearchParams>;
};

interface CmsPage {
  title: string;
  seoTitle: string | null;
  seoDescription: string | null;
  sections: Section[];
}

/** An address directly under the language is a category, or else a page staff published. */
async function find({ params }: Pick<Props, 'params'>) {
  const { lang, slug: raw } = await params;
  const slug = decodeURIComponent(raw);
  const store = await getStore(lang);
  const shop = await loadShop(store);
  const category = shop.categories.get(slug);
  if (category) return { store, shop, slug, category, page: null };
  const page = await api<CmsPage>(`/content/pages/${encodeURIComponent(slug)}`, store.query);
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
      <div className="home">
        <JsonLd data={meta?.structuredData} />
        <h1 className="vh">{page!.title}</h1>
        {page!.sections.map((section, i) => (
          <SectionView key={i} store={store} section={section} first={i === 0} />
        ))}
      </div>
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
