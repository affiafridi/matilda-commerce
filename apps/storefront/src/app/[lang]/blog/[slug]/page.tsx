import type { Metadata } from 'next';
import { ContentPage, type ContentView } from '@/components/content-page';
import { JsonLd, metadataOf, missing, seoMeta } from '@/lib/seo';
import { api, getStore } from '@/lib/server';

type Props = { params: Promise<{ lang: string; slug: string }> };

async function find({ params }: Props) {
  const { lang, slug: raw } = await params;
  const slug = decodeURIComponent(raw);
  const store = await getStore(lang);
  const post = await api<ContentView>(`/content/blog/${encodeURIComponent(slug)}`, store.query);
  if (!post) await missing();
  return { store, slug, post: post! };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { store, slug, post } = await find(props);
  return metadataOf(await seoMeta(store, 'BLOG_POST', slug), {
    title: post.seoTitle ?? post.title,
    description: post.seoDescription ?? post.excerpt ?? undefined,
  });
}

export default async function Page(props: Props) {
  const { store, slug, post } = await find(props);
  const meta = await seoMeta(store, 'BLOG_POST', slug);
  return (
    <>
      <JsonLd data={meta?.structuredData} />
      <ContentPage store={store} page={post} />
    </>
  );
}
