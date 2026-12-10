import { DesignedHome } from '@/components/designed-home';
import { SectionView } from '@/components/home-sections';
import { ProductCard } from '@/components/product-card';
import type { Metadata } from 'next';
import { JsonLd, metadataOf, seoMeta } from '@/lib/seo';
import { api, getStore } from '@/lib/server';
import { loadShop } from '@/lib/shop';
import type { Section } from '@/lib/types';
import { themeOf } from '@/themes';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const store = await getStore((await params).lang);
  const { theme, say } = themeOf(store);
  return metadataOf(await seoMeta(store, 'HOME'), {
    title: { absolute: store.brand.name },
    description: theme ? say(theme.text.about) : undefined,
  });
}

/** The homepage staff published; until there is one, the brand's designed home page. */
export default async function Home({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  const store = await getStore(lang);
  const published = await api<{ sections: Section[] }>('/content/homepage', store.query);
  const data = (await seoMeta(store, 'HOME'))?.structuredData;
  if (published?.sections.length) {
    return (
      <div className="home">
        <JsonLd data={data} />
        <h1 className="vh">{store.brand.name}</h1>
        {published.sections.map((section, i) => (
          <SectionView key={i} store={store} section={section} first={i === 0} />
        ))}
      </div>
    );
  }

  const { theme } = themeOf(store);
  const shop = await loadShop(store);
  if (theme) {
    return (
      <>
        <JsonLd data={data} />
        <DesignedHome store={store} shop={shop} theme={theme} />
      </>
    );
  }
  return (
    <>
      <h1 className="vh">{store.brand.name}</h1>
      <section>
        <div className="pgrid">
          {shop.newest.map((p, i) => (
            <ProductCard key={p.id} store={store} product={p} index={i} />
          ))}
        </div>
      </section>
    </>
  );
}
