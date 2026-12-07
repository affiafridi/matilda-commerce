'use client';

import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Clock, CreditCard, Package, Truck } from 'lucide-react';
import Link from 'next/link';
import { mediaUrl } from '@/lib/catalog';
import { errorMessage, useCan } from '@/lib/auth';
import { money, originLabel } from '@/lib/commerce';
import { http } from '@/lib/http';
import { useScope } from '../scope-context';
import { Alert, Button, cx } from '../ui/primitives';

interface Money {
  currency: string;
  totalMinor: number;
  orders: number;
}

interface Overview {
  date: string;
  today: { orders: number; sameDay: number; sales: Money[] };
  previous?: { orders: number; sales: Money[] };
  attention: {
    notStarted: number;
    awaitingPayment: number;
    deliveriesWithoutDriver: number;
    productsWithoutPrice: number | null;
  };
  slots: Array<{
    start: string | null;
    end: string | null;
    total: number;
    delivered: number;
    out: number;
    preparing: number;
    waiting: number;
  }>;
  branches: Array<{ branchId: string | null; orders: number; sales: Money[] }>;
  origins?: Array<{ channel: string | null; orders: number }>;
  bestSellers: Array<{
    productId: string;
    name: Record<string, string>;
    quantity: number;
    imageId?: string | null;
  }>;
}

const sum = (list: Money[]) =>
  list.length ? list.map((m) => money(m.totalMinor, m.currency)).join(' · ') : '—';
const average = (list: Money[]) =>
  list.length
    ? list.map((m) => money(Math.round(m.totalMinor / m.orders), m.currency)).join(' · ')
    : '—';

function Panel({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={title} className="rounded-lg border border-line bg-surface">
      <div className="flex items-center justify-between px-4 py-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

const Nothing = ({ children }: { children: string }) => (
  <p className="border-t border-line px-4 py-5 text-[13px] text-muted">{children}</p>
);

/** "+12% vs last Sunday"; nothing when there is no earlier figure to compare with. */
function change(now: number, before: number | undefined, suffix: string) {
  if (!before) return null;
  const percent = Math.round(((now - before) / before) * 100);
  return {
    text: `${percent > 0 ? '+' : percent < 0 ? '−' : ''}${Math.abs(percent)}%${suffix}`,
    down: percent < 0,
  };
}

/** Today's figures and what is waiting, for the brand and branch chosen in the top bar. */
export function HomeOverview() {
  const { scope, ready, key, branches } = useScope();
  const canView = useCan('orders.view');
  const overview = useQuery({
    queryKey: ['overview', key],
    enabled: ready && canView && !!scope.brandId,
    refetchInterval: 60_000,
    queryFn: () =>
      http.get<Overview>(
        `/admin/brands/${scope.brandId}/overview${scope.branchId ? `?branchId=${scope.branchId}` : ''}`,
      ),
  });

  if (!canView || !ready) return null;
  if (!scope.brandId) {
    return (
      <div className="mb-4">
        <Alert tone="info">Choose a brand in the top bar to see today&apos;s work.</Alert>
      </div>
    );
  }
  if (overview.isError) {
    return (
      <div className="mb-4 grid justify-items-start gap-2">
        <Alert tone="danger">
          {errorMessage(overview.error, 'We could not load today’s figures.')}
        </Alert>
        <Button variant="secondary" onClick={() => void overview.refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  const data = overview.data;
  if (!data) {
    return (
      <p role="status" className="mb-4 text-[13px] text-muted">
        Loading today&apos;s figures…
      </p>
    );
  }

  const { today, attention, previous } = data;
  const weekday = new Date(`${data.date}T00:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'long',
    timeZone: 'UTC',
  });
  const one = today.sales.length === 1 ? today.sales[0]! : null;
  const before = previous?.sales.find((m) => m.currency === one?.currency);
  const figures = [
    {
      label: 'Orders today',
      value: String(today.orders),
      note: change(today.orders, previous?.orders, ` vs last ${weekday}`),
    },
    {
      label: 'Sales today',
      value: sum(today.sales),
      note: one && change(one.totalMinor, before?.totalMinor, ''),
    },
    {
      label: 'Average order',
      value: average(today.sales),
      note:
        one && before
          ? change(one.totalMinor / one.orders, before.totalMinor / before.orders, '')
          : null,
    },
    {
      label: 'For delivery today',
      value: today.orders ? `${Math.round((today.sameDay / today.orders) * 100)}%` : '—',
      note: today.orders ? { text: `${today.sameDay} of ${today.orders}`, down: false } : null,
    },
  ];
  const plural = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
  const queue = [
    {
      n: attention.notStarted,
      lead: plural(attention.notStarted, 'order'),
      rest: 'due today and not started',
      href: '/production',
      icon: Clock,
      tone: 'bg-danger-bg text-danger',
    },
    {
      n: attention.awaitingPayment,
      lead: plural(attention.awaitingPayment, 'order'),
      rest: 'waiting for payment',
      href: '/orders?view=unpaid',
      icon: CreditCard,
      tone: 'bg-warn-bg text-warn',
    },
    {
      n: attention.deliveriesWithoutDriver,
      lead: plural(attention.deliveriesWithoutDriver, 'delivery', 'deliveries'),
      rest: 'today without a driver',
      href: '/deliveries',
      icon: Truck,
      tone: 'bg-warn-bg text-warn',
    },
    {
      n: attention.productsWithoutPrice ?? 0,
      lead: plural(attention.productsWithoutPrice ?? 0, 'published product'),
      rest: 'without a price',
      href: '/products',
      icon: Package,
      tone: 'bg-sunken text-muted',
    },
  ].filter((q) => q.n > 0);
  const branchName = (id: string | null) =>
    id ? (branches.find((b) => b.id === id)?.name ?? 'Branch') : 'No branch yet';
  const hour = (t: string) => {
    const [h = 0, m = 0] = t.split(':').map(Number);
    return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`;
  };

  return (
    <div className="grid gap-4">
      <dl className="grid grid-cols-2 overflow-hidden rounded-lg border border-line bg-surface lg:grid-cols-4">
        {figures.map((x) => (
          <div key={x.label} className="border-b border-e border-line px-4 py-3.5 lg:border-b-0">
            <dt className="text-xs text-muted">{x.label}</dt>
            <dd className="tabular mt-1 text-xl font-semibold">{x.value}</dd>
            {x.note && (
              <dd className={cx('mt-0.5 text-xs', x.note.down ? 'text-danger' : 'text-ok')}>
                {x.note.text}
              </dd>
            )}
          </div>
        ))}
      </dl>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid min-w-0 gap-4">
          <Panel title="Needs your attention">
            {queue.length === 0 ? (
              <Nothing>Nothing is waiting.</Nothing>
            ) : (
              <ul>
                {queue.map((q) => (
                  <li key={q.rest} className="border-t border-line">
                    <Link
                      href={q.href}
                      className="flex items-center gap-3 px-4 py-2.5 text-[13px] hover:bg-hover"
                    >
                      <span
                        className={cx('grid size-7 shrink-0 place-items-center rounded-md', q.tone)}
                      >
                        <q.icon size={15} aria-hidden />
                      </span>
                      <span className="flex-1">
                        <strong className="font-semibold">{q.lead}</strong> {q.rest}
                      </span>
                      <ChevronRight size={15} aria-hidden className="text-muted" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel
            title="Deliveries today by slot"
            action={
              <Link href="/deliveries" className="text-[13px] text-link">
                View all
              </Link>
            }
          >
            {data.slots.length === 0 ? (
              <Nothing>No orders are due today.</Nothing>
            ) : (
              <div className="px-4 pb-4">
                <ul aria-hidden className="mb-3 flex flex-wrap gap-4 text-xs text-muted">
                  {[
                    ['bg-ink', 'Delivered or out'],
                    ['bg-muted', 'Preparing'],
                    ['bg-sunken', 'Not started'],
                  ].map(([swatch, label]) => (
                    <li key={label} className="flex items-center gap-1.5">
                      <span className={cx('size-2 rounded-xs', swatch)} />
                      {label}
                    </li>
                  ))}
                </ul>
                <ul className="tabular grid gap-2.5 text-[13px]">
                  {data.slots.map((s) => {
                    const done = s.delivered + s.out;
                    const width = (n: number) => ({ width: `${(n / s.total) * 100}%` });
                    return (
                      <li
                        key={`${s.start}-${s.end}`}
                        className="grid grid-cols-[7.5rem_minmax(0,1fr)_4rem] items-center gap-3"
                      >
                        <span>
                          {s.start && s.end ? `${hour(s.start)} – ${hour(s.end)}` : 'Any time'}
                        </span>
                        <span
                          aria-hidden
                          className="flex h-2 overflow-hidden rounded-full bg-sunken"
                        >
                          <span className="bg-ink" style={width(done)} />
                          <span className="bg-muted" style={width(s.preparing)} />
                        </span>
                        <span className="text-muted">
                          {done} of {s.total}
                          <span className="sr-only">
                            {' '}
                            delivered or out, {s.preparing} preparing
                          </span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </Panel>
        </div>

        <div className="grid min-w-0 gap-4">
          {!!data.origins?.length && (
            <Panel title="Where orders came from">
              <ul className="tabular grid gap-2 border-t border-line px-4 py-3 text-[13px]">
                {data.origins.map((x) => {
                  const all = data.origins!.reduce((n, y) => n + y.orders, 0);
                  return (
                    <li key={x.channel ?? 'none'}>
                      <span className="flex justify-between gap-3">
                        {originLabel(x.channel)}
                        <span className="text-muted">
                          {x.orders} · {Math.round((x.orders / all) * 100)}%
                        </span>
                      </span>
                      <span aria-hidden className="mt-1 block h-1.5 rounded-full bg-sunken">
                        <span
                          className="block h-full rounded-full bg-ink"
                          style={{ width: `${(x.orders / all) * 100}%` }}
                        />
                      </span>
                    </li>
                  );
                })}
              </ul>
              <p className="px-4 pb-3 text-xs text-muted">Website orders, last 7 days.</p>
            </Panel>
          )}
          <Panel title="By branch">
            {data.branches.length === 0 ? (
              <Nothing>No orders today.</Nothing>
            ) : (
              <table className="tabular w-full text-[13px]">
                <thead>
                  <tr className="border-y border-line bg-raised text-xs text-muted">
                    {['Branch', 'Orders', 'Sales'].map((h, i) => (
                      <th
                        key={h}
                        scope="col"
                        className={cx('px-4 py-2 font-medium', i ? 'text-end' : 'text-start')}
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.branches.map((b) => (
                    <tr key={b.branchId ?? 'none'} className="border-b border-line last:border-b-0">
                      <th scope="row" className="px-4 py-2.5 text-start font-normal">
                        {branchName(b.branchId)}
                      </th>
                      <td className="px-4 py-2.5 text-end">{b.orders}</td>
                      <td className="px-4 py-2.5 text-end">{sum(b.sales)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>

          <Panel title="Best sellers this week">
            {data.bestSellers.length === 0 ? (
              <Nothing>Nothing sold in the last 7 days.</Nothing>
            ) : (
              <ul>
                {data.bestSellers.map((p) => (
                  <li
                    key={p.productId}
                    className="flex items-center gap-3 border-t border-line px-4 py-2 text-[13px]"
                  >
                    {p.imageId ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={mediaUrl(scope.brandId!, p.imageId, 'thumbnail')}
                        alt=""
                        className="size-9 rounded-md border border-line object-cover"
                      />
                    ) : (
                      <span aria-hidden className="size-9 rounded-md bg-sunken" />
                    )}
                    <span className="min-w-0 flex-1 truncate">
                      {p.name.en ?? Object.values(p.name)[0]}
                    </span>
                    <span className="tabular text-muted">{p.quantity} sold</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
