'use client';

import { usePathname } from 'next/navigation';
import { inLanguage } from '@/lib/navigation';

export function LanguageSwitch({
  label,
  current,
  languages,
}: {
  label: string;
  current: string;
  languages: Array<{ code: string; name: string }>;
}) {
  const pathname = usePathname();
  if (languages.length < 2) return null;
  return (
    <nav className="lang" aria-label={label}>
      {languages.map((l) => (
        // A full load, so the page direction and fonts change with the language.
        <a
          key={l.code}
          href={inLanguage(pathname, l.code)}
          lang={l.code}
          hrefLang={l.code}
          aria-current={l.code === current ? 'true' : undefined}
        >
          {l.name}
        </a>
      ))}
    </nav>
  );
}
