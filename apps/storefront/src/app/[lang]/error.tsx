'use client';

import { useParams } from 'next/navigation';
import { useEffect } from 'react';
import { translator } from '@/i18n';
import { reportError } from '@/lib/report-error';

export default function Failed({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => reportError(error), [error]);
  const { lang } = useParams<{ lang: string }>();
  const t = translator(lang);
  return (
    <div className="message" role="alert">
      <h1>{t('errorTitle')}</h1>
      <p>{t('errorText')}</p>
      <button type="button" className="btn" onClick={reset}>
        {t('retry')}
      </button>
    </div>
  );
}
