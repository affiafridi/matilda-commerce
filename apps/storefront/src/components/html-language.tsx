'use client';

import { useLayoutEffect } from 'react';

/** Keeps the page's language and direction right after a soft switch from one language to another. */
export function HtmlLanguage({ lang, dir }: { lang: string; dir: string }) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.lang = lang;
    root.dir = dir;
  }, [lang, dir]);
  return null;
}
