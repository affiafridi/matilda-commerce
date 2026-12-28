'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  Checkbox,
  DataTable,
  Drawer,
  PageHeader,
  Pager,
  SelectField,
  StatusTag,
  Toolbar,
  ViewTabs,
} from '@/components/ui/kit';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { errorMessage, useAuthSession, useCan } from '@/lib/auth';
import { fromMinor, toMinor } from '@/lib/catalog';
import { money, words } from '@/lib/commerce';
import type { Handover, RiderCash } from '@/lib/finance';
import { formatDateTime } from '@/lib/forms';
import { NeedsBrand, useBrandApi, useBrandPlaces } from '@/lib/ops';
import { ReasonDrawer, TextAreaField, useStaffNames } from '../orders/shared';

type View = 'riders' | 'waiting' | 'all';

/**
 * Cash on delivery between the door and the branch (D9-05): what each rider still holds, counting it
 * at the branch, and differences that wait for someone with `finance.reconcile`.
 */
export function CashScreen() {
  const { brandId, ready, api } = useBrandApi('finance');
  const { branches, branchName } = useBrandPlaces();
  const { nameOf } = useStaffNames();
  const canCount = useCan('finance.cash');
  const canDecide = useCan('finance.reconcile');
  const me = useAuthSession().data?.id ?? null;
  const queryClient = useQueryClient();
  const [limits, setLimits] = useState(false);
  const [view, setView] = useState<View>('riders');
  const [branchId, setBranchId] = useState('');
  const [page, setPage] = useState(1);
  const [counting, setCounting] = useState<RiderCash | null>(null);
  const [deciding, setDeciding] = useState<{
    handover: Handover;
    decision: 'APPROVE' | 'CANCEL';
  } | null>(null);

  const branchQuery = branchId ? `branchId=${branchId}` : '';
  const riders = useQuery({
    queryKey: ['finance', brandId, 'with-riders', branchId],
    enabled: !!brandId,
    refetchInterval: 60_000,
    queryFn: () => api.get<{ data: RiderCash[] }>(`cash/with-riders?${branchQuery}`),
  });
  const waiting = useQuery({
    queryKey: ['finance', brandId, 'handovers', 'waiting', branchId],
    enabled: !!brandId,
    queryFn: () =>
      api.get<{ data: Handover[]; total: number }>(
        `cash/handovers?status=NEEDS_APPROVAL&limit=100&${branchQuery}`,
      ),
  });
  const all = useQuery({
    queryKey: ['finance', brandId, 'handovers', 'all', branchId, page],
    enabled: !!brandId && view === 'all',
    queryFn: () =>
      api.get<{ data: Handover[]; page: number; limit: number; total: number }>(
        `cash/handovers?page=${page}&${branchQuery}`,
      ),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['finance', brandId] });
  const waitingCount = waiting.data?.total ?? 0;

  const handoverColumns = [
    { id: 'when', header: 'Counted', cell: (h: Handover) => formatDateTime(h.countedAt) },
    {
      id: 'who',
      header: 'Rider',
      cell: (h: Handover) => (
        <>
          {nameOf(h.riderStaffId)}
          <span className="block text-xs text-muted">
            {branchName(h.branchId)}
            {h.deliveries ? `, ${h.deliveries} deliveries` : ''}
          </span>
        </>
      ),
    },
    {
      id: 'expected',
      header: 'Expected',
      className: 'text-end',
      cell: (h: Handover) => money(h.expectedMinor, h.currencyCode),
    },
    {
      id: 'counted',
      header: 'Counted',
      className: 'text-end',
      cell: (h: Handover) => money(h.countedMinor, h.currencyCode),
    },
    {
      id: 'difference',
      header: 'Difference',
      className: 'text-end',
      cell: (h: Handover) =>
        h.differenceMinor === 0 ? (
          '—'
        ) : (
          <span className="text-danger">{money(h.differenceMinor, h.currencyCode)}</span>
        ),
    },
    {
      id: 'status',
      header: 'Status',
      cell: (h: Handover) => (
        <>
          <StatusTag value={h.status} label={words(h.status)} />
          {h.note && <span className="block text-xs text-muted">{h.note}</span>}
          {h.decisionNote && (
            <span className="block text-xs text-muted">
              {nameOf(h.decidedByStaffId)}: {h.decisionNote}
            </span>
          )}
        </>
      ),
    },
    {
      id: 'act',
      header: 'Decision',
      hideHeader: true,
      className: 'text-end',
      cell: (h: Handover) =>
        canDecide && h.status === 'NEEDS_APPROVAL' ? (
          // The person who counted, and the rider, never decide on the same cash.
          h.countedByStaffId === me || h.riderStaffId === me ? (
            <span className="text-xs text-muted">Someone else decides</span>
          ) : (
            <span className="inline-flex gap-2">
              <Button
                variant="primary"
                onClick={() => setDeciding({ handover: h, decision: 'APPROVE' })}
              >
                Accept difference
              </Button>
              <Button onClick={() => setDeciding({ handover: h, decision: 'CANCEL' })}>
                Recount
              </Button>
            </span>
          )
        ) : null,
    },
  ];

  return (
    <>
      <PageHeader
        title="Cash from riders"
        lede="Cash taken at the door stays with the rider until it is counted at the branch. Counting it records the payments. A count that does not match waits for a finance approver."
        actions={
          brandId && canDecide ? (
            <Button onClick={() => setLimits(true)}>Rider cash limit</Button>
          ) : undefined
        }
      />
      {!brandId ? (
        <NeedsBrand ready={ready} what="Cash on delivery" />
      ) : (
        <>
          <ViewTabs
            label="Cash views"
            value={view}
            onChange={(v) => {
              setView(v as View);
              setPage(1);
            }}
            views={[
              { id: 'riders', label: 'With riders', count: riders.data?.data.length || undefined },
              { id: 'waiting', label: 'Waiting for approval', count: waitingCount || undefined },
              { id: 'all', label: 'All handovers' },
            ]}
          />
          {branches.length > 1 && (
            <Toolbar>
              <SelectField
                compact
                label="Branch"
                value={branchId}
                onChange={(e) => {
                  setBranchId(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All branches</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </SelectField>
            </Toolbar>
          )}
          {view === 'riders' && (
            <>
              {waitingCount > 0 && (
                <Alert tone="warn" className="mb-3">
                  {waitingCount} handover{waitingCount === 1 ? '' : 's'} with a difference{' '}
                  {waitingCount === 1 ? 'waits' : 'wait'} for approval.{' '}
                  <button
                    type="button"
                    className="underline underline-offset-2"
                    onClick={() => setView('waiting')}
                  >
                    Review
                  </button>
                </Alert>
              )}
              <DataTable
                stack
                caption="Cash with riders"
                rows={riders.data?.data}
                rowKey={(r) => `${r.branchId}:${r.riderStaffId}:${r.currencyCode}`}
                loading={riders.isPending}
                error={
                  riders.isError
                    ? errorMessage(riders.error, 'We could not load cash with riders.')
                    : null
                }
                onRetry={() => void riders.refetch()}
                empty="No rider is holding cash. Cash appears here when a rider marks a cash on delivery order as delivered."
                columns={[
                  {
                    id: 'rider',
                    header: 'Rider',
                    cell: (r) => (
                      <>
                        <span className="font-semibold">{nameOf(r.riderStaffId)}</span>
                        <span className="block text-xs text-muted">{branchName(r.branchId)}</span>
                      </>
                    ),
                  },
                  {
                    id: 'orders',
                    header: 'Deliveries',
                    cell: (r) => (
                      <>
                        {r.collections.length}
                        <span className="block text-xs text-muted">
                          Oldest {formatDateTime(r.collections[0]?.collectedAt ?? '')}
                        </span>
                      </>
                    ),
                  },
                  {
                    id: 'total',
                    header: 'Holding',
                    className: 'text-end',
                    cell: (r) => (
                      <>
                        <span
                          className={r.overLimit ? 'font-semibold text-danger' : 'font-semibold'}
                        >
                          {money(r.totalMinor, r.currencyCode)}
                        </span>
                        {r.overLimit && r.limitMinor != null && (
                          <span className="block text-xs text-danger">
                            Over the branch limit of {money(r.limitMinor, r.currencyCode)}
                          </span>
                        )}
                      </>
                    ),
                  },
                  {
                    id: 'act',
                    header: 'Count',
                    hideHeader: true,
                    className: 'text-end',
                    cell: (r) =>
                      canCount && r.riderStaffId !== me ? (
                        <Button variant="primary" onClick={() => setCounting(r)}>
                          Count cash
                        </Button>
                      ) : null,
                  },
                ]}
              />
            </>
          )}
          {view === 'waiting' && (
            <DataTable
              stack
              caption="Handovers waiting for approval"
              rows={waiting.data?.data}
              rowKey={(h) => h.id}
              loading={waiting.isPending}
              error={
                waiting.isError ? errorMessage(waiting.error, 'We could not load handovers.') : null
              }
              onRetry={() => void waiting.refetch()}
              empty="Nothing waits for approval. Every count matched."
              columns={handoverColumns}
            />
          )}
          {view === 'all' && (
            <DataTable
              stack
              caption="Handovers"
              rows={all.data?.data}
              rowKey={(h) => h.id}
              loading={all.isPending}
              error={all.isError ? errorMessage(all.error, 'We could not load handovers.') : null}
              onRetry={() => void all.refetch()}
              empty="No cash has been counted yet."
              columns={handoverColumns}
              footer={
                all.data && (
                  <Pager
                    page={all.data.page}
                    pageSize={all.data.limit}
                    total={all.data.total}
                    onPage={setPage}
                  />
                )
              }
            />
          )}
          {counting && (
            <CountDrawer
              rider={counting}
              riderName={nameOf(counting.riderStaffId)}
              onClose={() => setCounting(null)}
              onDone={refresh}
            />
          )}
          {deciding && (
            <ReasonDrawer
              open
              title={
                deciding.decision === 'APPROVE'
                  ? 'Accept the difference'
                  : 'Send back for a recount'
              }
              intro={
                deciding.decision === 'APPROVE'
                  ? `The difference of ${money(deciding.handover.differenceMinor, deciding.handover.currencyCode)} is recorded on the day and the payments are recorded with the counted cash.`
                  : 'The deliveries go back to the rider so the cash can be counted again.'
              }
              submitLabel={deciding.decision === 'APPROVE' ? 'Accept difference' : 'Send back'}
              danger={deciding.decision === 'CANCEL'}
              onClose={() => setDeciding(null)}
              onSubmit={async (note) => {
                await api.post(`cash/handovers/${deciding.handover.id}/decision`, {
                  decision: deciding.decision,
                  note,
                });
                await refresh();
              }}
            />
          )}
          {limits && <LimitDrawer onClose={() => setLimits(false)} onDone={refresh} />}
          <p className="mt-3 text-[13px] text-muted">
            Riders enter the cash they took when they mark an order as delivered. Someone other than
            the rider counts it.
            {canDecide ? ' A rider holding more than the branch limit is shown in red.' : ''}
          </p>
        </>
      )}
    </>
  );
}

/** Counting a rider's cash: pick the deliveries handed over and enter what was counted. */
function CountDrawer({
  rider,
  riderName,
  onClose,
  onDone,
}: {
  rider: RiderCash;
  riderName: string;
  onClose: () => void;
  onDone: () => Promise<unknown>;
}) {
  const { api } = useBrandApi('finance');
  const [key] = useState(() => `handover-${crypto.randomUUID()}`);
  const [chosen, setChosen] = useState(() => new Set(rider.collections.map((c) => c.id)));
  const expected = rider.collections
    .filter((c) => chosen.has(c.id))
    .reduce((s, c) => s + c.collectedMinor, 0);
  // The count follows the deliveries ticked until the person types their own figure.
  const [typed, setTyped] = useState<string | null>(null);
  const counted = typed ?? fromMinor(expected, rider.currencyCode);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const countedMinor = toMinor(counted, rider.currencyCode);
  const differs = countedMinor !== null && countedMinor !== expected;
  const save = useMutation({
    mutationFn: () => {
      if (chosen.size === 0) throw new Error('Choose at least one delivery.');
      if (countedMinor === null)
        throw new Error('Enter the cash counted, for example 350 or 350.50.');
      if (differs && note.trim().length < 3) throw new Error('Say why the count is different.');
      return api.post<Handover>('cash/handovers', {
        branchId: rider.branchId,
        riderStaffId: rider.riderStaffId,
        collectionIds: [...chosen],
        countedMinor,
        ...(note.trim() ? { note: note.trim() } : {}),
        idempotencyKey: key,
      });
    },
    onSuccess: async () => {
      await onDone();
      onClose();
    },
    onError: (e) => setError(e instanceof Error && !('status' in e) ? e.message : errorMessage(e)),
  });
  const toggle = (id: string, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(id);
    else next.delete(id);
    setChosen(next);
  };
  return (
    <Drawer
      open
      wide
      title={`Count cash from ${riderName}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
            {differs ? 'Save, send for approval' : 'Save count'}
          </Button>
        </>
      }
    >
      <p className="mb-4 text-[13px] text-muted">
        Untick any delivery whose cash the rider is not handing over now. Expected:{' '}
        <strong className="text-ink">{money(expected, rider.currencyCode)}</strong>.
      </p>
      {error && (
        <Alert tone="danger" className="mb-4">
          {error}
        </Alert>
      )}
      <ul className="mb-4 divide-y divide-line rounded-lg border border-line">
        {rider.collections.map((c) => (
          <li key={c.id} className="flex items-start justify-between gap-3 px-3 pb-2">
            <Checkbox
              label={`${c.orderNumber}${c.recipientName ? `, ${c.recipientName}` : ''}`}
              help={`${formatDateTime(c.collectedAt)}${c.reason ? `. ${c.reason}` : ''}`}
              checked={chosen.has(c.id)}
              onChange={(e) => toggle(c.id, e.target.checked)}
            />
            <span className="tabular mt-4 text-[13px]">
              {money(c.collectedMinor, rider.currencyCode)}
              {c.collectedMinor !== c.dueMinor && (
                <span className="block text-xs text-muted">
                  of {money(c.dueMinor, rider.currencyCode)} due
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>
      <TextField
        label={`Cash counted (${rider.currencyCode})`}
        inputMode="decimal"
        value={counted}
        onChange={(e) => setTyped(e.target.value)}
      />
      {differs && (
        <>
          <Alert tone="warn" className="mt-3">
            The count is {money((countedMinor ?? 0) - expected, rider.currencyCode)} different from
            what the rider collected. A finance approver must accept it before the payments are
            recorded.
          </Alert>
          <TextAreaField
            label="Why is it different?"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </>
      )}
    </Drawer>
  );
}

/** The most cash a rider of a branch should hold before it is brought in (a warning, D9-12). */
function LimitDrawer({ onClose, onDone }: { onClose: () => void; onDone: () => Promise<unknown> }) {
  const { brandId, api } = useBrandApi('finance');
  const { branches } = useBrandPlaces();
  const [branchId, setBranchId] = useState(branches[0]?.id ?? '');
  const currency = useBranchCurrency(branchId);
  const current = useQuery({
    queryKey: ['finance', brandId, 'branch-setting', branchId],
    enabled: !!brandId && !!branchId,
    queryFn: () =>
      api.get<{ branchId: string; riderCashLimitMinor: number | null }>(
        `branches/${branchId}/settings`,
      ),
  });
  const [typed, setTyped] = useState<{ branchId: string; text: string } | null>(null);
  const shown =
    typed?.branchId === branchId
      ? typed.text
      : current.data?.riderCashLimitMinor != null
        ? fromMinor(current.data.riderCashLimitMinor, currency)
        : '';
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => {
      if (!branchId) throw new Error('Choose a branch.');
      const limit = shown.trim() === '' ? null : toMinor(shown, currency);
      if (shown.trim() !== '' && limit === null)
        throw new Error('Enter an amount, for example 2000 or 2000.50, or leave it empty.');
      return api.put(`branches/${branchId}/settings`, { riderCashLimitMinor: limit });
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
      title="Rider cash limit"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            busy={save.isPending}
            disabled={!branchId || current.isPending}
            onClick={() => save.mutate()}
          >
            Save limit
          </Button>
        </>
      }
    >
      <p className="mb-4 text-[13px] text-muted">
        When a rider holds more cash than this, they are shown in red so the cash can be brought in.
        Riders can still take cash. Leave it empty for no limit.
      </p>
      {error && (
        <Alert tone="danger" className="mb-4">
          {error}
        </Alert>
      )}
      {branches.length === 0 ? (
        <Alert tone="info">This brand has no branches yet.</Alert>
      ) : (
        <div className="grid gap-4">
          <SelectField
            label="Branch"
            value={branchId}
            onChange={(e) => {
              setBranchId(e.target.value);
              setError(null);
            }}
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </SelectField>
          {current.isError ? (
            <Alert tone="danger">
              {errorMessage(current.error, 'We could not load the limit.')}
            </Alert>
          ) : (
            <TextField
              label={`Limit per rider (${currency})`}
              inputMode="decimal"
              value={shown}
              disabled={current.isPending}
              onChange={(e) => setTyped({ branchId, text: e.target.value })}
            />
          )}
        </div>
      )}
    </Drawer>
  );
}

/** The currency of the market a branch serves (the brand's first market as a fallback). */
function useBranchCurrency(branchId: string): string {
  const { markets, branches } = useBrandPlaces();
  const branch = branches.find((b) => b.id === branchId);
  const market =
    markets.find((m) => branch?.markets.some((l) => l.marketId === m.id)) ?? markets[0];
  return (
    market?.currencies.find((c) => c.isDefault)?.currencyCode ??
    market?.currencies[0]?.currencyCode ??
    ''
  );
}
