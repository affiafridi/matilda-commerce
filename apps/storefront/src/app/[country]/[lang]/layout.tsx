import '@fontsource-variable/jost';
import '@fontsource/ibm-plex-sans-arabic/300.css';
import '@fontsource/ibm-plex-sans-arabic/400.css';
import '@fontsource/ibm-plex-sans-arabic/500.css';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Footer } from '@/components/footer';
import { Header } from '@/components/header';
import { translator } from '@/i18n';
import { getStore } from '@/lib/server';
import { loadShop } from '@/lib/shop';
import '../../globals.css';

type Params = Promise<{ country: string; lang: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { country, lang } = await params;
  const store = await getStore(country, lang);
  return {
    title: { default: store.brand.name, template: `%s | ${store.brand.name}` },
    icons: { icon: `/brands/${store.brand.themeKey}/logo.png` },
    ...(process.env.STOREFRONT_INDEXABLE !== 'true' && {
      robots: { index: false, follow: false },
    }),
  };
}

export default async function ShopLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Params;
}) {
  const { country, lang } = await params;
  const store = await getStore(country, lang);
  const shop = await loadShop(store);
  const t = translator(store.language.code);
  return (
    <html
      lang={store.language.code}
      dir={store.language.direction.toLowerCase()}
      data-theme={store.brand.themeKey}
    >
      <body>
        <a className="skip" href="#content">
          {t('skip')}
        </a>
        <Header store={store} shop={shop} />
        <main id="content">{children}</main>
        <Footer store={store} shop={shop} />
      </body>
    </html>
  );
}
