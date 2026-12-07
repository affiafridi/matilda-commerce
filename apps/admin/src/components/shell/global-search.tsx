'use client';

import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { nameIn, type Product } from '@/lib/catalog';
import type { OrderRow } from '@/lib/commerce';
import { http } from '@/lib/http';
import type { Customer, Page } from '@/lib/types';
import { useScope } from '../scope-context';

const LIMIT = 5;

interface Hit {
  id: string;
  href: string;
  title: string;
  detail: string;
}

/**
 * Ctrl K: one box over the order, product and customer list searches. Each list is asked only when
 * the person holds its view permission; the API still checks permission and scope.
 */
export function GlobalSearch({ permissions }: { permissions: ReadonlySet<string> }) {
  const router = useRouter();
  const { scope, key } = useScope();
  const brandId = scope.brandId;
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [term, setTerm] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(true);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  }, [open]);

  useEffect(() => {
    const timer = setTimeout(() => setTerm(text.trim()), 250);
    return () => clearTimeout(timer);
  }, [text]);

  const enabled = (permission: string) =>
    open && !!brandId && term.length >= 2 && permissions.has(permission);
  const q = encodeURIComponent(term);

  const orders = useQuery({
    queryKey: ['search', 'orders', key, term],
    enabled: enabled('orders.view'),
    queryFn: async (): Promise<Hit[]> => {
      const res = await http.get<{ items: OrderRow[] }>(
        `/admin/brands/${brandId}/orders?q=${q}&limit=${LIMIT}`,
      );
      return res.items.map((o) => ({
        id: o.id,
        href: `/orders/${o.id}`,
        title: o.number,
        detail: o.contactName,
      }));
    },
  });
  const products = useQuery({
    queryKey: ['search', 'products', key, term],
    enabled: enabled('products.view'),
    queryFn: async (): Promise<Hit[]> => {
      const res = await http.get<{ items: Product[] }>(
        `/admin/brands/${brandId}/catalog/products?search=${q}&pageSize=${LIMIT}`,
      );
      return res.items.map((p) => ({
        id: p.id,
        href: `/products/${p.id}`,
        title: nameIn(p.translations),
        detail: p.sku ?? '',
      }));
    },
  });
  const customers = useQuery({
    queryKey: ['search', 'customers', key, term],
    enabled: enabled('customers.view'),
    queryFn: async (): Promise<Hit[]> => {
      const res = await http.get<Page<Customer>>(
        `/admin/customers?search=${q}&pageSize=${LIMIT}&brandId=${brandId}`,
      );
      return res.items.map((c) => ({
        id: c.id,
        href: `/customers/${c.id}`,
        title: c.fullName,
        detail: c.email,
      }));
    },
  });

  const groups = [
    { label: 'Orders', permission: 'orders.view', query: orders },
    { label: 'Products', permission: 'products.view', query: products },
    { label: 'Customers', permission: 'customers.view', query: customers },
  ].filter((g) => permissions.has(g.permission));
  if (groups.length === 0) return <div />;

  const what = groups.map((g) => g.label.toLowerCase()).join(', ');
  const hits = groups.flatMap((g) => g.query.data ?? []);
  const searching = groups.some((g) => g.query.isFetching);
  const failed = groups.some((g) => g.query.isError);

  function close() {
    setOpen(false);
    setText('');
    setTerm('');
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Search ${what}`}
        aria-keyshortcuts="Control+K"
        className="flex h-8 items-center gap-2 justify-self-end rounded-md px-2 text-chrome-muted hover:bg-chrome-2 md:w-full md:max-w-xl md:justify-self-center md:border md:border-chrome-line md:bg-chrome-2 md:px-2.5"
      >
        <Search size={16} aria-hidden />
        <span className="hidden flex-1 truncate text-start text-[13px] md:block">
          Search {what}
        </span>
        <kbd className="hidden rounded-sm border border-chrome-line px-1.5 font-sans text-[11px] md:block">
          Ctrl K
        </kbd>
      </button>
      <dialog
        ref={dialog}
        aria-label="Search"
        onClose={close}
        onClick={(e) => {
          if (e.target === dialog.current) close();
        }}
        className="mx-auto mt-[10dvh] max-h-[70dvh] w-[36rem] max-w-[calc(100vw-1rem)] rounded-lg border border-line bg-surface p-0 text-ink shadow-pop"
      >
        {open && (
          <>
            <form
              role="search"
              onSubmit={(e) => {
                e.preventDefault();
                const first = hits[0];
                if (!first) return;
                close();
                router.push(first.href);
              }}
              className="border-b border-line p-2"
            >
              <input
                type="search"
                autoFocus
                value={text}
                onChange={(e) => setText(e.target.value)}
                aria-label={`Search ${what}`}
                placeholder={`Search ${what}`}
                className="h-9 w-full rounded-md border border-line-strong bg-surface px-3 text-sm"
              />
            </form>
            <div className="p-1.5">
              <p role="status" className="px-2.5 py-2 text-[13px] text-muted empty:hidden">
                {!brandId
                  ? 'Choose a brand in the top bar to search.'
                  : term.length < 2
                    ? 'Type at least two characters.'
                    : searching
                      ? 'Searching…'
                      : failed
                        ? 'Part of the search could not be loaded.'
                        : hits.length === 0
                          ? 'Nothing matches.'
                          : ''}
              </p>
              {groups.map((group) =>
                group.query.data?.length ? (
                  <section key={group.label} aria-label={group.label}>
                    <h2 className="px-2.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted">
                      {group.label}
                    </h2>
                    <ul>
                      {group.query.data.map((hit) => (
                        <li key={hit.id}>
                          <Link
                            href={hit.href}
                            onClick={close}
                            className="flex justify-between gap-3 rounded-sm px-2.5 py-1.5 text-[13px] hover:bg-hover"
                          >
                            <span className="truncate">{hit.title}</span>
                            <span className="truncate text-muted">{hit.detail}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null,
              )}
            </div>
          </>
        )}
      </dialog>
    </>
  );
}
