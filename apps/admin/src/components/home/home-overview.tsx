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

/** A titled block. The header always has a rule under it, so every panel reads the same. */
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
    <section
      aria-label={title}
      className="overflow-hidden rounded-lg border border-line bg-surface"
    >
      <div className="flex h-11 items-center justify-between gap-3 border-b border-line px-4">
        <h2 className="text-sm font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

const PanelLink = ({ href, children }: { href: string; children: string }) => (
  <Link href={href} className="text-[13px] text-link hover:underline">
    {children}
  </Link>
);

const Hint = ({ children }: { children: string }) => (
  <span className="text-xs text-muted">{children}</span>
);

const Nothing = ({ children }: { children: string }) => (
  <p className="px-4 py-6 text-center text-[13px] text-muted">{children}</p>
);

/** Grey blocks in the shape of the page, so nothing jumps when the figures arrive. */
function Skeleton() {
  const block = 'rounded bg-sunken motion-safe:animate-pulse';
  return (
    <div role="status" aria-label="Loading today’s figures" className="grid gap-4">
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="grid gap-2 bg-surface px-4 py-3.5">
            <span className={cx(block, 'h-3 w-20')} />
            <span className={cx(block, 'h-6 w-28')} />
            <span className={cx(block, 'h-3 w-24')} />
          </div>
        ))}
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        {[180, 220].map((h) => (
          <div key={h} style={{ height: h }} className="rounded-lg border border-line bg-surface" />
        ))}
      </div>
    </div>
  );
}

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
  if (!data) return <Skeleton />;

  const { today, attention, previous } = data;
  const day = new Date(`${data.date}T00:00:00Z`);
  const weekday = day.toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' });
  const fullDate = day.toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
  const vs = ` vs last ${weekday}`;
  const one = today.sales.length === 1 ? today.sales[0]! : null;
  const before = previous?.sales.find((m) => m.currency === one?.currency);
  type Note = { text: string; tone: 'up' | 'down' | 'plain' } | null;
  const trend = (c: ReturnType<typeof change>): Note =>
    c && { text: c.text, tone: c.down ? 'down' : 'up' };
  const figures: Array<{ label: string; value: string; note: Note }> = [
    {
      label: 'Orders today',
      value: String(today.orders),
      note: trend(change(today.orders, previous?.orders, vs)),
    },
    {
      label: 'Sales today',
      value: sum(today.sales),
      note: one ? trend(change(one.totalMinor, before?.totalMinor, vs)) : null,
    },
    {
      label: 'Average order',
      value: average(today.sales),
      note:
        one && before
          ? trend(change(one.totalMinor / one.orders, before.totalMinor / before.orders, vs))
          : null,
    },
    {
      label: 'For delivery today',
      value: today.orders ? `${Math.round((today.sameDay / today.orders) * 100)}%` : '—',
      note: today.orders
        ? { text: `${today.sameDay} of ${today.orders} orders`, tone: 'plain' }
        : null,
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

  const originTotal = (data.origins ?? []).reduce((n, y) => n + y.orders, 0);

  return (
    <div className="grid gap-4">
      <p className="-mt-2 text-[13px] text-muted">
        {fullDate} <span aria-hidden>·</span> Updates every minute
      </p>

      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line lg:grid-cols-4">
        {figures.map((x) => (
          <div key={x.label} className="flex flex-col bg-surface px-4 py-3.5">
            <dt className="text-xs font-medium text-muted">{x.label}</dt>
            <dd className="tabular mt-1.5 truncate text-[22px] leading-7 font-semibold">
              {x.value}
            </dd>
            {/* Always one line tall, so the four figures stay level. */}
            <dd
              className={cx(
                'mt-1 h-4 text-xs leading-4',
                x.note?.tone === 'down' && 'text-danger',
                x.note?.tone === 'up' && 'text-ok',
                x.note?.tone === 'plain' && 'text-muted',
              )}
            >
              {x.note?.text}
            </dd>
          </div>
        ))}
      </dl>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid min-w-0 gap-4">
          <Panel
            title="Needs your attention"
            action={
              queue.length > 0 && (
                <span className="tabular rounded-sm bg-sunken px-1.5 text-xs leading-5 font-medium text-ink-2">
                  {queue.length}
                </span>
              )
            }
          >
            {queue.length === 0 ? (
              <Nothing>Nothing is waiting. You are all caught up.</Nothing>
            ) : (
              <ul className="divide-y divide-line">
                {queue.map((q) => (
                  <li key={q.rest}>
                    <Link
                      href={q.href}
                      className="group flex h-12 items-center gap-3 px-4 text-[13px] hover:bg-hover"
                    >
                      <span
                        className={cx('grid size-7 shrink-0 place-items-center rounded-md', q.tone)}
                      >
                        <q.icon size={15} aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1 truncate">
                        <strong className="font-semibold">{q.lead}</strong> {q.rest}
                      </span>
                      <ChevronRight
                        size={15}
                        aria-hidden
                        className="shrink-0 text-muted group-hover:text-ink"
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel
            title="Deliveries today by slot"
            action={<PanelLink href="/deliveries">View all</PanelLink>}
          >
            {data.slots.length === 0 ? (
              <Nothing>No orders are due today.</Nothing>
            ) : (
              <div className="px-4 py-3.5">
                <ul className="tabular grid gap-3 text-[13px]">
                  {data.slots.map((s) => {
                    const done = s.delivered + s.out;
                    const width = (n: number) => ({ width: `${(n / s.total) * 100}%` });
                    return (
                      <li
                        key={`${s.start}-${s.end}`}
                        className="grid grid-cols-[9.5rem_minmax(0,1fr)_4.5rem] items-center gap-4"
                      >
                        <span className="whitespace-nowrap">
                          {s.start && s.end ? `${hour(s.start)} – ${hour(s.end)}` : 'Any time'}
                        </span>
                        <span
                          aria-hidden
                          className="flex h-2 overflow-hidden rounded-full bg-sunken"
                        >
                          <span className="bg-ink" style={width(done)} />
                          <span className="bg-muted" style={width(s.preparing)} />
                        </span>
                        <span className="text-end whitespace-nowrap text-muted">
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
                <ul
                  aria-hidden
                  className="mt-4 flex flex-wrap gap-x-5 gap-y-1 border-t border-line pt-3 text-xs text-muted"
                >
                  {[
                    ['bg-ink', 'Delivered or out'],
                    ['bg-muted', 'Preparing'],
                    ['bg-sunken border border-line-strong', 'Not started'],
                  ].map(([swatch, label]) => (
                    <li key={label} className="flex items-center gap-1.5">
                      <span className={cx('size-2 rounded-full', swatch)} />
                      {label}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Panel>
        </div>

        <div className="grid min-w-0 gap-4">
          {!!data.origins?.length && (
            <Panel title="Where orders came from" action={<Hint>Last 7 days</Hint>}>
              <ul className="tabular grid gap-3 px-4 py-3.5 text-[13px]">
                {data.origins.map((x) => {
                  const share = originTotal ? (x.orders / originTotal) * 100 : 0;
                  return (
                    <li key={x.channel ?? 'none'}>
                      <span className="flex items-baseline justify-between gap-3">
                        <span className="truncate">{originLabel(x.channel)}</span>
                        <span className="shrink-0 text-muted">
                          {x.orders} <span aria-hidden>·</span> {Math.round(share)}%
                        </span>
                      </span>
                      <span aria-hidden className="mt-1.5 block h-1.5 rounded-full bg-sunken">
                        <span
                          className="block h-full rounded-full bg-ink"
                          style={{ width: `${share}%` }}
                        />
                      </span>
                    </li>
                  );
                })}
              </ul>
            </Panel>
          )}

          <Panel title="By branch" action={<Hint>Today</Hint>}>
            {data.branches.length === 0 ? (
              <Nothing>No orders today.</Nothing>
            ) : (
              <table className="tabular w-full text-[13px]">
                <thead>
                  <tr className="border-b border-line bg-raised text-xs text-muted">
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
                <tbody className="divide-y divide-line">
                  {data.branches.map((b) => (
                    <tr key={b.branchId ?? 'none'}>
                      <th
                        scope="row"
                        className={cx(
                          'max-w-0 truncate px-4 py-2.5 text-start font-normal',
                          !b.branchId && 'text-muted',
                        )}
                      >
                        {branchName(b.branchId)}
                      </th>
                      <td className="w-16 px-4 py-2.5 text-end">{b.orders}</td>
                      <td className="px-4 py-2.5 text-end whitespace-nowrap">{sum(b.sales)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>

          <Panel title="Best sellers" action={<Hint>Last 7 days</Hint>}>
            {data.bestSellers.length === 0 ? (
              <Nothing>Nothing sold in the last 7 days.</Nothing>
            ) : (
              <ol className="divide-y divide-line">
                {data.bestSellers.map((p, i) => (
                  <li key={p.productId}>
                    <Link
                      href={`/products/${p.productId}`}
                      className="flex h-13 items-center gap-3 px-4 text-[13px] hover:bg-hover"
                    >
                      <span className="tabular w-3 shrink-0 text-xs text-muted">{i + 1}</span>
                      {p.imageId ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={mediaUrl(scope.brandId!, p.imageId, 'thumbnail')}
                          alt=""
                          className="size-9 shrink-0 rounded-md border border-line object-cover"
                        />
                      ) : (
                        <span aria-hidden className="size-9 shrink-0 rounded-md bg-sunken" />
                      )}
                      <span className="min-w-0 flex-1 truncate">
                        {p.name.en ?? Object.values(p.name)[0]}
                      </span>
                      <span className="tabular shrink-0 text-muted">{p.quantity} sold</span>
                    </Link>
                  </li>
                ))}
              </ol>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
