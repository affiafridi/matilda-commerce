'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { DataTable, PageHeader, SelectField, StatusTag, Toolbar } from '@/components/ui/kit';
import { TextField } from '@/components/ui/primitives';
import { errorMessage } from '@/lib/auth';
import { type DeliveryTrip, dayText, money, slotText, words } from '@/lib/commerce';
import { formatDateTime } from '@/lib/forms';
import { NeedsBrand, useBrandApi, useBrandPlaces } from '@/lib/ops';
import { useStaffNames } from './shared';

const STATUSES = ['ASSIGNED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED'] as const;
/** Dispatch view: every delivery attempt of a day, with who has it and how it went. Assigning is done on the order. */
export function DeliveriesScreen() {
  const { brandId, ready, api } = useBrandApi('delivery');
  const { branches, branchName } = useBrandPlaces();
  const { nameOf } = useStaffNames();
  const [branchId, setBranchId] = useState('');
  const [date, setDate] = useState('');
  const [status, setStatus] = useState('');
  const today = new Date().toLocaleDateString('en-CA');

  const board = useQuery({
    queryKey: ['orders', brandId, 'deliveries', branchId, date, status],
    enabled: !!brandId,
    refetchInterval: 30_000,
    queryFn: () => {
      const params = new URLSearchParams();
      if (branchId) params.set('branchId', branchId);
      if (date) params.set('date', date);
      if (status) params.set('status', status);
      return api.get<{ items: DeliveryTrip[] }>(`board?${params}`);
    },
  });

  return (
    <>
      <PageHeader title="Deliveries" />
      <p className="-mt-2 mb-4 max-w-prose text-[13px] text-muted">
        Orders that have a rider, and how each trip went. Orders still waiting for a rider are under{' '}
        <Link href="/orders?view=unassigned" className="text-link underline underline-offset-2">
          Orders, Not assigned
        </Link>
        ; open one and press Assign a rider.
      </p>
      {!brandId ? (
        <NeedsBrand ready={ready} what="Deliveries" />
      ) : (
        <>
          <Toolbar>
            {branches.length > 1 && (
              <SelectField
                compact
                label="Branch"
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
              >
                <option value="">All branches</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </SelectField>
            )}
            <TextField
              label="Delivery day"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
            <SelectField
              compact
              label="Status"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="">All</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {words(s)}
                </option>
              ))}
            </SelectField>
          </Toolbar>
          <DataTable
            stack
            caption="Delivery attempts"
            rows={board.data?.items}
            rowKey={(t) => t.id}
            loading={board.isPending}
            error={
              board.isError ? errorMessage(board.error, 'We could not load deliveries.') : null
            }
            onRetry={() => void board.refetch()}
            empty="No deliveries match."
            columns={[
              {
                id: 'when',
                header: 'Day and time',
                cell: (t) => (
                  <span className="whitespace-nowrap">
                    {t.order.deliveryDate ? dayText(t.order.deliveryDate, today) : '—'}
                    <span className="block text-xs text-muted">
                      {slotText(t.order.slotStart, t.order.slotEnd)}
                    </span>
                  </span>
                ),
              },
              {
                id: 'order',
                header: 'Order',
                cell: (t) => (
                  <Link
                    href={`/orders/${t.order.id}`}
                    className="font-semibold underline-offset-2 hover:underline"
                  >
                    {t.order.number}
                  </Link>
                ),
              },
              {
                id: 'to',
                header: 'Deliver to',
                cell: (t) => (
                  <>
                    {t.order.recipientName}, {t.order.recipientPhone}
                    <span className="block text-xs text-muted">
                      {[t.order.address.line1, t.order.address.line2, t.order.address.city]
                        .filter(Boolean)
                        .join(', ')}
                    </span>
                    {t.order.instructions && (
                      <span className="block text-xs text-muted">{t.order.instructions}</span>
                    )}
                  </>
                ),
              },
              {
                id: 'branch',
                header: 'Branch',
                cell: (t) => (t.order.branchId ? branchName(t.order.branchId) : '—'),
              },
              {
                id: 'rider',
                header: 'Rider',
                cell: (t) => (
                  <>
                    {nameOf(t.riderStaffId)}
                    {t.attempt > 1 && (
                      <span className="block text-xs text-muted">Try {t.attempt}</span>
                    )}
                  </>
                ),
              },
              {
                id: 'status',
                header: 'Status',
                cell: (t) => (
                  <>
                    <StatusTag value={t.status} label={words(t.status)} />
                    {t.failureReason && (
                      <span className="block text-xs text-muted">{t.failureReason}</span>
                    )}
                    {t.finishedAt && (
                      <span className="block text-xs text-muted">
                        {formatDateTime(t.finishedAt)}
                      </span>
                    )}
                  </>
                ),
              },
              {
                id: 'collect',
                header: 'Cash to collect',
                className: 'text-end',
                cell: (t) =>
                  t.order.collect
                    ? money(t.order.collect.amountMinor, t.order.collect.currency)
                    : '—',
              },
            ]}
          />
        </>
      )}
    </>
  );
}
