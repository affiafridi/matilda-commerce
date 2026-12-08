'use client';

import { useParams } from 'next/navigation';
import { translator } from '@/i18n';

export default function NotFound() {
  const { country, lang } = useParams<{ country: string; lang: string }>();
  const t = translator(lang);
  return (
    <div className="sect message">
      <h1>{t('notFoundTitle')}</h1>
      <p>{t('notFoundText')}</p>
      <a className="btn" href={`/${country}/${lang}`}>
        {t('backHome')}
      </a>
    </div>
  );
}
