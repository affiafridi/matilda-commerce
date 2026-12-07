'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import {
  DataTable,
  PageHeader,
  Pager,
  SearchBox,
  StatusTag,
  Toolbar,
  ViewTabs,
} from '@/components/ui/kit';
import { DateRangeFilter, FilterMenu } from '@/components/ui/filters';
import { errorMessage, useCan } from '@/lib/auth';
import {
  FULFILLMENT_STATUSES,
  ORDER_SOURCES,
  ORDER_STATUSES,
  ORIGIN_OPTIONS,
  originLabel,
  PAYMENT_STATUSES,
  type OrderRow,
  money,
  progress,
  words,
} from '@/lib/commerce';
import { NeedsBrand, useBrandApi, useBrandPlaces } from '@/lib/ops';

const PAGE_SIZE = 25;

const VIEWS = [
  { id: 'all', label: 'All' },
  { id: 'needs', label: 'Needs action' },
  { id: 'today', label: 'Delivery today' },
  { id: 'scheduled', label: 'Scheduled' },
  { id: 'unpaid', label: 'Unpaid' },
  { id: 'unassigned', label: 'Not assigned' },
  { id: 'hold', label: 'On hold' },
];

/** The day `offset` days from now as the staff member's own clock shows it, in YYYY-MM-DD. */
const dayFrom = (offset: number) =>
  new Date(Date.now() + offset * 86_400_000).toLocaleDateString('en-CA');

/** The filters a built-in view stands for. */
function viewFilters(view: string) {
  const today = dayFrom(0);
  return {
    view: view === 'needs' ? 'needs_action' : view === 'scheduled' ? 'scheduled' : '',
    status:
      view === 'unpaid'
        ? 'PENDING_PAYMENT'
        : view === 'hold'
          ? 'ON_HOLD'
          : view === 'unassigned'
            ? 'CONFIRMED'
            : '',
    fulfillmentStatus: view === 'unassigned' ? 'UNASSIGNED' : '',
    paymentStatus: '',
    deliveryFrom: view === 'today' ? today : '',
    deliveryTo: view === 'today' ? today : '',
  };
}

const slot = (o: OrderRow) =>
  o.slotStart ? `${o.slotStart.replace(':00', '')}–${o.slotEnd?.replace(':00', '')}` : '';
const dateWord = (date: string) =>
  date === dayFrom(0)
    ? 'Today'
    : date === dayFrom(1)
      ? 'Tomorrow'
      : new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', {
          day: 'numeric',
          month: 'short',
          timeZone: 'UTC',
        });

/** Orders of the brand within the signed-in person's scope, with the filters dispatch uses. */
export function OrdersScreen({ startView = 'all' }: { startView?: string }) {
  const { brandId, ready, api } = useBrandApi('orders');
  const { branches, branchName } = useBrandPlaces();
  const canCreate = useCan('orders.create');
  const known = VIEWS.some((v) => v.id === startView) ? startView : 'all';
  const [view, setView] = useState(known);
  const [filters, setFilters] = useState(() => ({
    source: '',
    origin: '',
    branchId: '',
    q: '',
    sort: '',
    ...viewFilters(known),
  }));
  const [page, setPage] = useState(1);
  const set = (patch: Partial<typeof filters>) => {
    setFilters((f) => ({ ...f, ...patch }));
    // A filter changed by hand no longer matches the named view.
    if (Object.keys(patch).some((k) => k in viewFilters('all'))) setView('');
    setPage(1);
  };
  const showView = (id: string) => {
    setView(id);
    setFilters((f) => ({ ...f, ...viewFilters(id) }));
    setPage(1);
  };

  const list = useQuery({
    queryKey: ['orders', brandId, filters, page],
    enabled: !!brandId,
    queryFn: () => {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(PAGE_SIZE),
        today: dayFrom(0),
      });
      for (const [k, v] of Object.entries(filters)) if (v) params.set(k, v);
      return api.get<{
        items: OrderRow[];
        total: number;
        counts?: { needsAction: number; deliveryToday: number };
      }>(`?${params}`);
    },
  });
  const counts = list.data?.counts;
  const views = VIEWS.map((v) => ({
    ...v,
    count:
      v.id === 'needs' ? counts?.needsAction : v.id === 'today' ? counts?.deliveryToday : undefined,
  }));

  const chip = (
    label: string,
    key: keyof typeof filters,
    options: ReadonlyArray<readonly [string, string]>,
    multiple = true,
  ) => (
    <FilterMenu
      label={label}
      multiple={multiple}
      value={filters[key]}
      options={options.map(([id, text]) => ({ id, label: text }))}
      onChange={(value) => set({ [key]: value })}
    />
  );
  const filtered = (
    [
      'status',
      'paymentStatus',
      'fulfillmentStatus',
      'branchId',
      'source',
      'origin',
      'deliveryFrom',
    ] as const
  ).some((k) => filters[k]);
  const names = (values: readonly string[]) => values.map((v) => [v, words(v)] as const);
  const today = dayFrom(0);

  return (
    <>
      <PageHeader
        title="Orders"
        actions={
          canCreate &&
          brandId && (
            <Link
              href="/orders/new"
              className="inline-flex h-8 items-center rounded-md bg-action px-3 text-[13px] font-medium text-action-ink hover:bg-action-hover"
            >
              Create order
            </Link>
          )
        }
      />
      {!brandId ? (
        <NeedsBrand ready={ready} what="Orders" />
      ) : (
        <>
          <div className="rounded-t-lg border border-b-0 border-line bg-surface">
            <ViewTabs label="Order views" views={views} value={view} onChange={showView} />
          </div>
          <Toolbar>
            <SearchBox
              label="Search orders"
              placeholder="Number, name or phone"
              onSearch={(v) => set({ q: v })}
            />
            {chip('Status', 'status', names(ORDER_STATUSES))}
            {chip('Payment', 'paymentStatus', names(PAYMENT_STATUSES))}
            {chip('Delivery status', 'fulfillmentStatus', names(FULFILLMENT_STATUSES))}
            {branches.length > 1 &&
              chip(
                'Branch',
                'branchId',
                branches.map((b) => [b.id, b.name] as const),
              )}
            {chip('Channel', 'source', names(ORDER_SOURCES))}
            {chip('Origin', 'origin', ORIGIN_OPTIONS)}
            <DateRangeFilter
              label="Delivery"
              from={filters.deliveryFrom}
              to={filters.deliveryTo}
              onChange={(deliveryFrom, deliveryTo) => set({ deliveryFrom, deliveryTo })}
            />
            {chip('Sort', 'sort', [['delivery', 'Delivery slot']], false)}
            {filtered && (
              <button
                type="button"
                onClick={() => {
                  showView('all');
                  setFilters((f) => ({ ...f, source: '', origin: '', branchId: '' }));
                }}
                className="text-[13px] font-semibold text-link"
              >
                Clear all
              </button>
            )}
          </Toolbar>
          <DataTable
            stack
            caption="Orders"
            rows={list.data?.items}
            rowKey={(o) => o.id}
            loading={list.isPending}
            error={list.isError ? errorMessage(list.error, 'We could not load orders.') : null}
            onRetry={() => void list.refetch()}
            empty="No orders match."
            columns={[
              {
                id: 'number',
                header: 'Order',
                cell: (o) => (
                  <Link
                    href={`/orders/${o.id}`}
                    className="font-semibold underline-offset-2 hover:underline"
                  >
                    {o.number}
                  </Link>
                ),
              },
              {
                id: 'delivery',
                header: 'Delivery',
                cell: (o) => (
                  <>
                    <span
                      className={progress(o, today).tone === 'danger' ? 'text-danger' : undefined}
                    >
                      {o.deliveryDate ? `${dateWord(o.deliveryDate)} ${slot(o)}` : '—'}
                    </span>
                    {o.deliveryArea && (
                      <span className="block text-xs text-muted">{o.deliveryArea}</span>
                    )}
                  </>
                ),
              },
              { id: 'customer', header: 'Customer', cell: (o) => o.contactName },
              {
                id: 'branch',
                header: 'Branch',
                cell: (o) => (
                  <span className="text-muted">
                    {o.branchId ? branchName(o.branchId) : 'No branch yet'}
                  </span>
                ),
              },
              {
                id: 'payment',
                header: 'Payment',
                cell: (o) => <StatusTag value={o.paymentStatus} label={words(o.paymentStatus)} />,
              },
              {
                id: 'status',
                header: 'Status',
                cell: (o) => {
                  const p = progress(o, today);
                  return <StatusTag value={o.status} label={p.label} tone={p.tone} />;
                },
              },
              {
                id: 'total',
                header: 'Total',
                className: 'text-end',
                cell: (o) => money(o.totalMinor, o.currency),
              },
              {
                id: 'origin',
                header: 'Origin',
                cell: (o) => (
                  <>
                    <span className={o.originChannel ? undefined : 'text-muted'}>
                      {originLabel(o.originChannel)}
                    </span>
                    {(o.originSource || o.originCampaign) && (
                      <span className="block text-xs text-muted">
                        {[o.originSource, o.originCampaign].filter(Boolean).join(' · ')}
                      </span>
                    )}
                  </>
                ),
              },
            ]}
          />
          <Pager page={page} pageSize={PAGE_SIZE} total={list.data?.total ?? 0} onPage={setPage} />
        </>
      )}
    </>
  );
}
