'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { DataTable, PageHeader, Pager, SearchBox, SelectField, Toolbar } from '@/components/ui/kit';
import { errorMessage } from '@/lib/auth';
import { ORDER_STATUSES, PAYMENT_STATUSES, type OrderRow, money, words } from '@/lib/commerce';
import { formatDateTime } from '@/lib/forms';
import { NeedsBrand, useBrandApi } from '@/lib/ops';

const PAGE_SIZE = 25;

/** Orders of the brand, newest first. Read-only: order management is Phase 6 (D5-18). */
export function OrdersScreen() {
  const { brandId, ready, api } = useBrandApi('orders');
  const [status, setStatus] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);

  const list = useQuery({
    queryKey: ['orders', brandId, status, paymentStatus, q, page],
    enabled: !!brandId,
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
      if (status) params.set('status', status);
      if (paymentStatus) params.set('paymentStatus', paymentStatus);
      if (q) params.set('q', q);
      return api.get<{ items: OrderRow[]; total: number }>(`?${params}`);
    },
  });

  return (
    <>
      <PageHeader
        title="Orders"
        lede="Orders as checkout recorded them. Prices and details are frozen when an order is placed. Changing orders arrives with order management."
      />
      {!brandId ? (
        <NeedsBrand ready={ready} what="Orders" />
      ) : (
        <>
          <Toolbar>
            <SearchBox
              label="Search orders"
              placeholder="Number, name or email"
              onSearch={(v) => {
                setQ(v);
                setPage(1);
              }}
            />
            <SelectField
              compact
              label="Order status"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All</option>
              {ORDER_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {words(s)}
                </option>
              ))}
            </SelectField>
            <SelectField
              compact
              label="Payment status"
              value={paymentStatus}
              onChange={(e) => {
                setPaymentStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All</option>
              {PAYMENT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {words(s)}
                </option>
              ))}
            </SelectField>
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
              { id: 'delivery', header: 'Delivery', cell: (o) => o.deliveryDate ?? '—' },
              { id: 'status', header: 'Status', cell: (o) => words(o.status) },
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
