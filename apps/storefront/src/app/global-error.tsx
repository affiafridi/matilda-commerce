'use client';

import { usePathname } from 'next/navigation';
import { translator } from '@/i18n';
import '@/styles/shell.css';
import '@/styles/extra.css';

/** Shown when the layout itself fails, for example while the shop's data cannot be reached. */
export default function GlobalError({ reset }: { reset: () => void }) {
  const lang = usePathname()?.split('/')[1] === 'ar' ? 'ar' : 'en';
  const t = translator(lang);
  return (
    <html lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      <head>
        <title>{t('errorTitle')}</title>
      </head>
      <body>
        <main className="message" role="alert">
          <h1>{t('errorTitle')}</h1>
          <p>{t('errorText')}</p>
          <button type="button" className="btn" onClick={reset}>
            {t('retry')}
          </button>
        </main>
      </body>
    </html>
  );
}
