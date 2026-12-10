'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { type PageKind as Kind, pageKind as kindOf } from '@/lib/page-kind';
import {
  AccountSkeleton,
  FormSkeleton,
  HomeSkeleton,
  ListingSkeleton,
  PageSkeleton,
  ProductSkeleton,
} from './skeletons';

const VIEW: Record<Kind, () => React.JSX.Element> = {
  home: HomeSkeleton,
  product: ProductSkeleton,
  listing: ListingSkeleton,
  account: AccountSkeleton,
  form: FormSkeleton,
  page: PageSkeleton,
};

/**
 * The page's skeleton, shown the moment a visitor follows a link to another page and until it
 * arrives. Pages that can be "not found" or moved have no loading screen of their own: it would
 * make the server answer before it knows, so a missing page would not get its 404 and an old
 * address would not get its permanent redirect.
 */
export function NavSkeleton({ categories }: { categories: string[] }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const [kind, setKind] = useState<Kind | null>(null);

  // The new page has arrived.
  useEffect(() => {
    queueMicrotask(() => setKind(null));
  }, [pathname, search]);

  useEffect(() => {
    const known = new Set(categories);
    let timer: ReturnType<typeof setTimeout>;
    const click = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element | null)?.closest?.('a[href]');
      if (!(link instanceof HTMLAnchorElement)) return;
      if (link.target && link.target !== '_self') return;
      if (link.hasAttribute('download') || link.origin !== location.origin) return;
      // Same page (a filter, a hash): the page shows its own progress.
      if (link.pathname === location.pathname) return;
      const next = kindOf(link.pathname, known);
      if (!next) return;
      setKind(next);
      window.scrollTo({ top: 0 });
      clearTimeout(timer);
      timer = setTimeout(() => setKind(null), 12000);
    };
    // Next.js links cancel the browser's own navigation, so a cancelled click still counts.
    document.addEventListener('click', click);
    const back = () => setKind(null);
    window.addEventListener('popstate', back);
    return () => {
      document.removeEventListener('click', click);
      window.removeEventListener('popstate', back);
      clearTimeout(timer);
    };
  }, [categories]);

  if (!kind) return null;
  const View = VIEW[kind];
  return (
    <div className="navsk" aria-hidden>
      <View />
    </div>
  );
}
