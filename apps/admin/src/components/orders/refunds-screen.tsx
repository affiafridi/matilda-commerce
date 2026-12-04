'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import {
  Drawer,
  DataTable,
  PageHeader,
  SelectField,
  StatusTag,
  Toolbar,
} from '@/components/ui/kit';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { errorMessage, useCan } from '@/lib/auth';
import { REFUND_STATUSES, type RefundRow, money, words } from '@/lib/commerce';
import { formatDateTime } from '@/lib/forms';
import { NeedsBrand, useBrandApi } from '@/lib/ops';
import { ReasonDrawer, useStaffNames } from './shared';

const tone = (s: string) =>
  ['REJECTED', 'FAILED'].includes(s) ? 'FAILED' : s === 'COMPLETED' ? 'ACTIVE' : 'DRAFT';

/**
 * Refund queue. Whoever asked cannot approve; above the market's threshold a second, different
 * person must approve too. The buttons only reflect this: the server enforces it.
 */
export function RefundsScreen() {
  const { brandId, ready, api } = useBrandApi('refunds');
  const canDecide = useCan('refunds.approve');
  const { nameOf } = useStaffNames();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState('');
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [processing, setProcessing] = useState<RefundRow | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const list = useQuery({
    queryKey: ['refunds', brandId, status],
    enabled: !!brandId,
    queryFn: () => api.get<{ items: RefundRow[] }>(status ? `?status=${status}` : ''),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['refunds', brandId] });

  const approve = useMutation({
    mutationFn: (id: string) => api.post(`${id}/approve`),
    onSuccess: async () => {
      setProblem(null);
      await refresh();
    },
    onError: (e) => setProblem(errorMessage(e)),
  });

  return (
    <>
      <PageHeader
        title="Refunds"
        lede="Requests to return money. One person asks, a different person approves, and finance records the return."
      />
      {!brandId ? (
        <NeedsBrand ready={ready} what="Refunds" />
      ) : (
        <>
          {problem && (
            <Alert tone="danger" className="mb-3">
              {problem}
            </Alert>
          )}
          <Toolbar>
            <SelectField
              compact
              label="Status"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="">All</option>
              {REFUND_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {words(s)}
                </option>
              ))}
            </SelectField>
          </Toolbar>
          <DataTable
            caption="Refunds"
            rows={list.data?.items}
            rowKey={(r) => r.id}
            loading={list.isPending}
            error={list.isError ? errorMessage(list.error, 'We could not load refunds.') : null}
            onRetry={() => void list.refetch()}
            empty="No refunds."
            columns={[
              { id: 'at', header: 'Asked', cell: (r) => formatDateTime(r.requestedAt) },
              {
                id: 'order',
                header: 'Order',
                cell: (r) => (
                  <Link
                    href={`/orders/${r.orderId}`}
                    className="underline-offset-2 hover:underline"
                  >
                    {r.orderNumber}
                  </Link>
                ),
              },
              {
                id: 'amount',
                header: 'Amount',
                className: 'text-end',
                cell: (r) => money(r.amountMinor, r.currency),
              },
              {
                id: 'by',
                header: 'Asked by',
                cell: (r) => (
                  <>
                    {nameOf(r.requestedByStaffId)}
                    <span className="block text-xs text-muted">{r.reason}</span>
                  </>
                ),
              },
              {
                id: 'status',
                header: 'Status',
                cell: (r) => (
                  <>
                    <StatusTag value={tone(r.status)} label={words(r.status)} />
                    {r.awaitingSecondApproval && (
                      <span className="block text-xs text-muted">Needs a second approver</span>
                    )}
                    {r.rejectionReason && (
                      <span className="block text-xs text-muted">{r.rejectionReason}</span>
                    )}
                    {r.failureReason && (
                      <span className="block text-xs text-muted">{r.failureReason}</span>
                    )}
                    {r.providerReference && (
                      <span className="block text-xs text-muted">Ref {r.providerReference}</span>
                    )}
                  </>
                ),
              },
              {
                id: 'act',
                header: 'Decision',
                hideHeader: true,
                className: 'text-end',
                cell: (r) =>
                  !canDecide ? null : r.status === 'REQUESTED' ? (
                    <span className="inline-flex gap-2">
                      <Button
                        variant="primary"
                        busy={approve.isPending}
                        onClick={() => approve.mutate(r.id)}
                      >
                        Approve
                      </Button>
                      <Button variant="danger" onClick={() => setRejecting(r.id)}>
                        Reject
                      </Button>
                    </span>
                  ) : r.status === 'APPROVED' || r.status === 'FAILED' ? (
                    <Button variant="primary" onClick={() => setProcessing(r)}>
                      {r.status === 'FAILED' ? 'Try again' : 'Return the money'}
                    </Button>
                  ) : null,
              },
            ]}
          />
          {rejecting && (
            <ReasonDrawer
              open
              title="Reject this refund"
              intro="The person who asked will see your reason."
              submitLabel="Reject refund"
              danger
              onClose={() => setRejecting(null)}
              onSubmit={async (reason) => {
                await api.post(`${rejecting}/reject`, { reason });
                await refresh();
              }}
            />
          )}
          {processing && (
            <ProcessDrawer
              refund={processing}
              onClose={() => setProcessing(null)}
              onDone={refresh}
            />
          )}
        </>
      )}
    </>
  );
}

/** Online refunds go back through the provider; cash on delivery and manual ones are recorded with a finance reference. */
function ProcessDrawer({
  refund,
  onClose,
  onDone,
}: {
  refund: RefundRow;
  onClose: () => void;
  onDone: () => Promise<unknown>;
}) {
  const { api } = useBrandApi('refunds');
  const online = !['COD', 'MANUAL'].includes(refund.provider);
  const [reference, setReference] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => {
      if (!online && reference.trim().length < 3) {
        throw new Error('Enter the bank or finance reference of the payment you made.');
      }
      return api.post(`${refund.id}/process`, online ? {} : { reference: reference.trim() });
    },
    onSuccess: async () => {
      await onDone();
      onClose();
    },
    onError: (e) => setError(e instanceof Error && !('status' in e) ? e.message : errorMessage(e)),
  });
  return (
    <Drawer
      open
      title="Return the money"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
            {online ? 'Refund through the provider' : 'Record as returned'}
          </Button>
        </>
      }
    >
      <p className="mb-4 text-[13px] text-muted">
        {money(refund.amountMinor, refund.currency)} for order {refund.orderNumber}.{' '}
        {online
          ? 'The money is sent back through the same payment provider the customer paid with.'
          : 'This payment was not taken online. Return the money yourself, then record how.'}
      </p>
      {error && (
        <Alert tone="danger" className="mb-4">
          {error}
        </Alert>
      )}
      {!online && (
        <TextField
          label="Reference"
          help="Bank transfer number or cash receipt."
          value={reference}
          onChange={(e) => setReference(e.target.value)}
        />
      )}
    </Drawer>
  );
}
