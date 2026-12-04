'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import {
  DataTable,
  PageHeader,
  Pager,
  SearchBox,
  SelectField,
  StatusTag,
  Toolbar,
} from '@/components/ui/kit';
import { TextField } from '@/components/ui/primitives';
import { errorMessage, useCan } from '@/lib/auth';
import {
  FULFILLMENT_STATUSES,
  ORDER_SOURCES,
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  type OrderRow,
  money,
  words,
} from '@/lib/commerce';
import { formatDateTime } from '@/lib/forms';
import { NeedsBrand, useBrandApi, useBrandPlaces } from '@/lib/ops';

const PAGE_SIZE = 25;

const STATUS_TONE: Record<string, string> = {
  CANCELLED: 'DEACTIVATED',
  COMPLETED: 'ACTIVE',
  CONFIRMED: 'ACTIVE',
  ON_HOLD: 'DRAFT',
  PENDING_PAYMENT: 'DRAFT',
};
const tone = (status: string) => STATUS_TONE[status] ?? 'INACTIVE';

/** Orders of the brand within the signed-in person's scope, newest first, with the filters dispatch uses. */
export function OrdersScreen() {
  const { brandId, ready, api } = useBrandApi('orders');
  const { branches, branchName } = useBrandPlaces();
  const canCreate = useCan('orders.create');
  const [filters, setFilters] = useState({
    status: '',
    paymentStatus: '',
    fulfillmentStatus: '',
    source: '',
    branchId: '',
    deliveryFrom: '',
    deliveryTo: '',
    q: '',
  });
  const [page, setPage] = useState(1);
  const set = (patch: Partial<typeof filters>) => {
    setFilters((f) => ({ ...f, ...patch }));
    setPage(1);
  };

  const list = useQuery({
    queryKey: ['orders', brandId, filters, page],
    enabled: !!brandId,
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
      for (const [k, v] of Object.entries(filters)) if (v) params.set(k, v);
      return api.get<{ items: OrderRow[]; total: number }>(`?${params}`);
    },
  });

  const select = (
    label: string,
    key: keyof typeof filters,
    options: ReadonlyArray<readonly [string, string]>,
  ) => (
    <SelectField
      compact
      label={label}
      value={filters[key]}
      onChange={(e) => set({ [key]: e.target.value })}
    >
      <option value="">All</option>
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </SelectField>
  );
  const names = (values: readonly string[]) => values.map((v) => [v, words(v)] as const);

  return (
    <>
      <PageHeader
        title="Orders"
        actions={
          canCreate &&
          brandId && (
            <Link
              href="/orders/new"
              className="inline-flex h-9 items-center rounded-md border border-line-strong px-3 text-[13px] font-medium hover:bg-sunken"
            >
              New order
            </Link>
          )
        }
        lede="Every order you may see, with its payment, preparation and delivery. Open an order to hold, change, cancel, assign or refund it."
      />
      {!brandId ? (
        <NeedsBrand ready={ready} what="Orders" />
      ) : (
        <>
          <Toolbar>
            <SearchBox
              label="Search orders"
              placeholder="Number, name or email"
              onSearch={(v) => set({ q: v })}
            />
            {select('Order status', 'status', names(ORDER_STATUSES))}
            {select('Payment status', 'paymentStatus', names(PAYMENT_STATUSES))}
            {select('Delivery status', 'fulfillmentStatus', names(FULFILLMENT_STATUSES))}
            {select('Source', 'source', names(ORDER_SOURCES))}
            {branches.length > 1 &&
              select(
                'Branch',
                'branchId',
                branches.map((b) => [b.id, b.name] as const),
              )}
            <TextField
              label="Delivery from"
              type="date"
              value={filters.deliveryFrom}
              onChange={(e) => set({ deliveryFrom: e.target.value })}
            />
            <TextField
              label="Delivery to"
              type="date"
              value={filters.deliveryTo}
              onChange={(e) => set({ deliveryTo: e.target.value })}
            />
          </Toolbar>
          <DataTable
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
                    className="font-medium underline-offset-2 hover:underline"
                  >
                    {o.number}
                  </Link>
                ),
              },
              { id: 'placed', header: 'Placed', cell: (o) => formatDateTime(o.placedAt) },
              { id: 'source', header: 'Source', cell: (o) => words(o.source) },
              {
                id: 'customer',
                header: 'Customer',
                cell: (o) => (
                  <>
                    {o.contactName}
                    <span className="block text-xs text-muted">{o.contactEmail}</span>
                  </>
                ),
              },
              {
                id: 'delivery',
                header: 'Delivery',
                cell: (o) => (
                  <>
                    {o.deliveryDate ?? '—'}
                    <span className="block text-xs text-muted">
                      {o.branchId ? branchName(o.branchId) : 'No branch yet'}
                    </span>
                  </>
                ),
              },
              {
                id: 'status',
                header: 'Status',
                cell: (o) => <StatusTag value={tone(o.status)} label={words(o.status)} />,
              },
              {
                id: 'fulfillment',
                header: 'Delivery status',
                cell: (o) => words(o.fulfillmentStatus),
              },
              { id: 'payment', header: 'Payment', cell: (o) => words(o.paymentStatus) },
              {
                id: 'total',
                header: 'Total',
                className: 'text-end',
                cell: (o) => money(o.totalMinor, o.currency),
              },
            ]}
          />
          <Pager page={page} pageSize={PAGE_SIZE} total={list.data?.total ?? 0} onPage={setPage} />
        </>
      )}
    </>
  );
}
