'use client';

import { useParams } from 'next/navigation';
import { translator } from '@/i18n';

export default function NotFound() {
  const { lang } = useParams<{ lang: string }>();
  const t = translator(lang);
  return (
    <div className="message">
      <h1>{t('notFoundTitle')}</h1>
      <p>{t('notFoundText')}</p>
      <a className="btn" href={lang === 'en' ? '/' : `/${lang}`}>
        {t('backHome')}
      </a>
    </div>
  );
}
