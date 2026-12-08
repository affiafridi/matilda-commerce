'use client';

import { useParams } from 'next/navigation';
import { translator } from '@/i18n';

export default function Failed({ reset }: { reset: () => void }) {
  const { lang } = useParams<{ lang: string }>();
  const t = translator(lang);
  return (
    <div className="sect message" role="alert">
      <h1>{t('errorTitle')}</h1>
      <p>{t('errorText')}</p>
      <button type="button" className="btn" onClick={reset}>
        {t('retry')}
      </button>
    </div>
  );
}
