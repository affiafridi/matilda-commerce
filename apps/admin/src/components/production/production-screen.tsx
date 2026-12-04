'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { ReasonDrawer, useStaffNames } from '@/components/orders/shared';
import { DataTable, PageHeader, SelectField, StatusTag, Toolbar } from '@/components/ui/kit';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { errorMessage, useCan } from '@/lib/auth';
import { PRODUCTION_STATUSES, type ProductionTask, textOf, words } from '@/lib/commerce';
import { formatDateTime } from '@/lib/forms';
import { NeedsBrand, useBrandApi, useBrandPlaces } from '@/lib/ops';

/** Readable choices from the frozen line: customization answers, add-ons and bundle parts. */
function describeItem(item: ProductionTask['item']): string[] {
  const parts: string[] = [];
  const list = (value: unknown) => (Array.isArray(value) ? value : []);
  for (const o of list(item.options)) {
    const r = o as Record<string, unknown>;
    const value = r.text ?? r.choiceKey ?? r.value;
    if (typeof r.optionKey === 'string' && typeof value === 'string') {
      parts.push(`${r.optionKey}: ${value}`);
    }
  }
  for (const a of list(item.addOns)) {
    const r = a as Record<string, unknown>;
    const name = typeof r.name === 'string' ? r.name : textOf(r.name as Record<string, string>);
    if (name)
      parts.push(`Add-on: ${name}${typeof r.quantity === 'number' ? ` × ${r.quantity}` : ''}`);
  }
  for (const b of list(item.bundleItems)) {
    const r = b as Record<string, unknown>;
    const name = typeof r.name === 'string' ? r.name : textOf(r.name as Record<string, string>);
    if (name) parts.push(`Includes: ${name}`);
  }
  return parts;
}

/** What a task may do next, from the production state machine. */
const NEXT: Record<
  string,
  Array<{ to: string; label: string; reason?: boolean; primary?: boolean }>
> = {
  QUEUED: [{ to: 'IN_PREPARATION', label: 'Start', primary: true }],
  ASSIGNED: [{ to: 'IN_PREPARATION', label: 'Start', primary: true }],
  IN_PREPARATION: [
    { to: 'QUALITY_CHECK', label: 'Quality check' },
    { to: 'READY', label: 'Ready', primary: true },
  ],
  QUALITY_CHECK: [
    { to: 'READY', label: 'Ready', primary: true },
    { to: 'REWORK', label: 'Send back', reason: true },
  ],
  READY: [{ to: 'REWORK', label: 'Send back', reason: true }],
  REWORK: [{ to: 'IN_PREPARATION', label: 'Start again', primary: true }],
};

const tone = (s: string) => (s === 'READY' ? 'ACTIVE' : s === 'REWORK' ? 'FAILED' : 'INACTIVE');

/** The kitchen's list of what to prepare, in the order it is due. Bakers see items and notes, never prices or contacts. */
export function ProductionScreen() {
  const { brandId, ready, api } = useBrandApi('production');
  const { branches, branchName } = useBrandPlaces();
  const { staff, nameOf } = useStaffNames();
  const canUpdate = useCan('production.update');
  const canAssign = useCan('production.assign');
  const queryClient = useQueryClient();
  const [branchId, setBranchId] = useState('');
  const [date, setDate] = useState('');
  const [status, setStatus] = useState('');
  const [sendBack, setSendBack] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const board = useQuery({
    queryKey: ['production', brandId, branchId, date, status],
    enabled: !!brandId,
    refetchInterval: 30_000,
    queryFn: () => {
      const params = new URLSearchParams();
      if (branchId) params.set('branchId', branchId);
      if (date) params.set('date', date);
      if (status) params.set('status', status);
      return api.get<{ items: ProductionTask[] }>(`board?${params}`);
    },
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['production', brandId] });

  const move = useMutation({
    mutationFn: (v: { id: string; status: string; reason?: string }) =>
      api.post(`tasks/${v.id}/status`, {
        status: v.status,
        ...(v.reason ? { reason: v.reason } : {}),
      }),
    onSuccess: async () => {
      setProblem(null);
      await refresh();
    },
    onError: (e) => setProblem(errorMessage(e)),
  });
  const assign = useMutation({
    mutationFn: (v: { id: string; assigneeStaffId: string | null }) =>
      api.post(`tasks/${v.id}/assign`, { assigneeStaffId: v.assigneeStaffId }),
    onSuccess: async () => {
      setProblem(null);
      await refresh();
    },
    onError: (e) => setProblem(errorMessage(e)),
  });

  return (
    <>
      <PageHeader
        title="Production"
        lede="What to prepare, by the time it is due. The list refreshes by itself."
      />
      {!brandId ? (
        <NeedsBrand ready={ready} what="Production" />
      ) : (
        <>
          {problem && (
            <Alert tone="danger" className="mb-3">
              {problem}
            </Alert>
          )}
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
              label="Due on"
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
              <option value="">All open</option>
              {PRODUCTION_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {words(s)}
                </option>
              ))}
            </SelectField>
          </Toolbar>
          <DataTable
            caption="Production tasks"
            rows={board.data?.items}
            rowKey={(t) => t.id}
            loading={board.isPending}
            error={board.isError ? errorMessage(board.error, 'We could not load the tasks.') : null}
            onRetry={() => void board.refetch()}
            empty="Nothing to prepare."
            columns={[
              { id: 'due', header: 'Due', cell: (t) => formatDateTime(t.dueAt) },
              {
                id: 'item',
                header: 'Item',
                cell: (t) => (
                  <>
                    <span className="font-medium">
                      {t.item.quantity} × {textOf(t.item.name)}
                    </span>
                    {t.item.sku && <span className="block text-xs text-muted">{t.item.sku}</span>}
                    {describeItem(t.item).map((line) => (
                      <span key={line} className="block text-xs text-ink-2">
                        {line}
                      </span>
                    ))}
                    {t.instructions && (
                      <span className="block text-xs text-muted">Note: {t.instructions}</span>
                    )}
                  </>
                ),
              },
              {
                id: 'order',
                header: 'Order',
                cell: (t) => (
                  <>
                    <Link
                      href={`/orders/${t.order.id}`}
                      className="underline-offset-2 hover:underline"
                    >
                      {t.order.number}
                    </Link>
                    <span className="block text-xs text-muted">
                      {t.order.deliveryDate ?? '—'} {t.order.slotStart ?? ''}
                      {t.order.slotEnd ? ` to ${t.order.slotEnd}` : ''}
                    </span>
                    {t.order.giftMessage && (
                      <span className="block text-xs text-muted">Card: {t.order.giftMessage}</span>
                    )}
                  </>
                ),
              },
              { id: 'branch', header: 'Branch', cell: (t) => branchName(t.branchId) },
              {
                id: 'status',
                header: 'Status',
                cell: (t) => <StatusTag value={tone(t.status)} label={words(t.status)} />,
              },
              {
                id: 'who',
                header: 'Assigned to',
                cell: (t) =>
                  canAssign ? (
                    <SelectField
                      compact
                      hideLabel
                      label={`Assign task of order ${t.order.number}`}
                      value={t.assigneeStaffId ?? ''}
                      onChange={(e) =>
                        assign.mutate({ id: t.id, assigneeStaffId: e.target.value || null })
                      }
                    >
                      <option value="">Nobody</option>
                      {staff.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.fullName}
                        </option>
                      ))}
                    </SelectField>
                  ) : (
                    nameOf(t.assigneeStaffId)
                  ),
              },
              {
                id: 'act',
                header: 'Next step',
                hideHeader: true,
                className: 'text-end',
                cell: (t) =>
                  canUpdate ? (
                    <span className="inline-flex flex-wrap justify-end gap-2">
                      {(NEXT[t.status] ?? []).map((n) => (
                        <Button
                          key={n.to}
                          variant={n.primary ? 'primary' : 'secondary'}
                          busy={move.isPending}
                          onClick={() =>
                            n.reason ? setSendBack(t.id) : move.mutate({ id: t.id, status: n.to })
                          }
                        >
                          {n.label}
                        </Button>
                      ))}
                    </span>
                  ) : null,
              },
            ]}
          />
          {sendBack && (
            <ReasonDrawer
              open
              title="Send back for rework"
              intro="Say what needs to be done again."
              label="What is wrong"
              submitLabel="Send back"
              onClose={() => setSendBack(null)}
              onSubmit={async (reason) => {
                await api.post(`tasks/${sendBack}/status`, { status: 'REWORK', reason });
                await refresh();
              }}
            />
          )}
        </>
      )}
    </>
  );
}
