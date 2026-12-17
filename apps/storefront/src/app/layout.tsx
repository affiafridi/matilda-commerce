import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { getStore } from '@/lib/server';

/**
 * The page's outer shell. It stays in place when a visitor switches language, so that switch is a
 * soft navigation like any other (see HtmlLanguage, which updates lang and dir on the way).
 */
export default async function RootLayout({ children }: { children: ReactNode }) {
  const path = (await headers()).get('x-matilda-path') ?? '/';
  const store = await getStore(path.split('/')[1] === 'ar' ? 'ar' : 'en');
  return (
    <html
      lang={store.language.code}
      dir={store.language.direction.toLowerCase()}
      data-theme={store.brand.themeKey}
    >
      <body>{children}</body>
    </html>
  );
}
