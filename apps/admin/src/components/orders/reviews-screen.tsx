'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { DataTable, PageHeader, Pager, StatusTag, ViewTabs } from '@/components/ui/kit';
import { Alert, Button } from '@/components/ui/primitives';
import { errorMessage, useCan } from '@/lib/auth';
import { words } from '@/lib/commerce';
import { formatDateTime } from '@/lib/forms';
import { NeedsBrand, useBrandApi } from '@/lib/ops';

interface Review {
  id: string;
  productName: string;
  orderId: string;
  rating: number;
  title: string | null;
  body: string | null;
  displayName: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt: string;
}
interface Page {
  total: number;
  pending: number;
  page: number;
  pageSize: number;
  items: Review[];
}

const stars = (n: number) => '★'.repeat(n) + '☆'.repeat(5 - n);
const LINK = 'font-semibold underline underline-offset-4';

/** Customer reviews waiting for a decision, and the ones already shown or turned down. */
export function ReviewsScreen() {
  const { brandId, ready, api } = useBrandApi('reviews');
  const canModerate = useCan('reviews.moderate');
  const queryClient = useQueryClient();
  const [tab, setTab] = useState('PENDING');
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);

  const list = useQuery({
    queryKey: ['reviews', brandId, tab, page],
    enabled: !!brandId,
    queryFn: () => api.get<Page>(`?page=${page}${tab === 'ALL' ? '' : `&status=${tab}`}`),
  });
  const decide = useMutation({
    mutationFn: (v: { id: string; status: Review['status'] }) =>
      api.post(`${v.id}/moderate`, { status: v.status }),
    onSuccess: async () => {
      setError(null);
      await queryClient.invalidateQueries({ queryKey: ['reviews', brandId] });
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const pending = list.data?.pending;
  const tabs = (
    <ViewTabs
      label="Review views"
      views={[
        { id: 'PENDING', label: 'Waiting for approval', ...(pending ? { count: pending } : {}) },
        { id: 'APPROVED', label: 'Shown on the website' },
        { id: 'REJECTED', label: 'Not shown' },
        { id: 'ALL', label: 'All' },
      ]}
      value={tab}
      onChange={(v) => {
        setTab(v);
        setPage(1);
      }}
    />
  );
  const act = (r: Review, status: Review['status'], label: string) => (
    <Button
      variant="quiet"
      size="sm"
      className={LINK}
      disabled={decide.isPending}
      onClick={() => decide.mutate({ id: r.id, status })}
    >
      {label}
    </Button>
  );

  return (
    <>
      <PageHeader title="Reviews" />
      {!brandId ? (
        <NeedsBrand ready={ready} what="Reviews" />
      ) : (
        <>
          <div className="mb-4">{tabs}</div>
          {error && (
            <Alert tone="danger" className="mb-4">
              {error}
            </Alert>
          )}
          <DataTable
            caption="Reviews"
            rows={list.data?.items}
            rowKey={(r) => r.id}
            loading={list.isPending}
            error={list.isError ? errorMessage(list.error, 'We could not load reviews.') : null}
            onRetry={() => void list.refetch()}
            empty={tab === 'PENDING' ? 'Nothing is waiting for approval.' : 'No reviews here yet.'}
            footer={
              list.data && (
                <Pager
                  page={page}
                  pageSize={list.data.pageSize}
                  total={list.data.total}
                  onPage={setPage}
                />
              )
            }
            columns={[
              {
                id: 'review',
                header: 'Review',
                cell: (r) => (
                  <div className="max-w-xl">
                    <span className="tabular" aria-label={`${r.rating} out of 5`}>
                      {stars(r.rating)}
                    </span>
                    {r.title && <span className="block font-medium">{r.title}</span>}
                    {r.body && (
                      <span className="block whitespace-pre-line text-[13px] text-ink-2">
                        {r.body}
                      </span>
                    )}
                    {!r.title && !r.body && (
                      <span className="block text-xs text-muted">Rating only</span>
                    )}
                  </div>
                ),
              },
              { id: 'product', header: 'Product', cell: (r) => r.productName || '—' },
              {
                id: 'customer',
                header: 'Customer',
                cell: (r) => (
                  <>
                    {r.displayName}
                    <Link
                      href={`/orders/${r.orderId}`}
                      className="block text-xs text-muted underline-offset-2 hover:underline"
                    >
                      View the order
                    </Link>
                  </>
                ),
              },
              { id: 'at', header: 'Written', cell: (r) => formatDateTime(r.createdAt) },
              {
                id: 'status',
                header: 'Status',
                cell: (r) => (
                  <StatusTag
                    value={r.status}
                    label={r.status === 'PENDING' ? 'Waiting' : words(r.status)}
                  />
                ),
              },
              {
                id: 'actions',
                header: 'Decide',
                hideHeader: true,
                className: 'text-end',
                cell: (r) =>
                  !canModerate ? null : (
                    <div className="flex justify-end gap-3">
                      {r.status !== 'APPROVED' && act(r, 'APPROVED', 'Approve')}
                      {r.status === 'PENDING' && act(r, 'REJECTED', 'Reject')}
                      {r.status === 'APPROVED' && act(r, 'REJECTED', 'Hide')}
                    </div>
                  ),
              },
            ]}
          />
        </>
      )}
    </>
  );
}
