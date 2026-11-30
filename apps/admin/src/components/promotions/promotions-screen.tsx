'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  Checkbox,
  DataTable,
  Drawer,
  PageHeader,
  Pager,
  SearchBox,
  SelectField,
  StatusTag,
  Toolbar,
} from '@/components/ui/kit';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { errorMessage, useCan } from '@/lib/auth';
import { fromLocalInput, fromMinor, toLocalInput, toMinor } from '@/lib/catalog';
import { words } from '@/lib/commerce';
import { failure } from '@/components/delivery/shared';
import { NeedsBrand, toInt, useBrandApi, useBrandPlaces, useProducts } from '@/lib/ops';

interface Promotion {
  id: string;
  code: string;
  kind: 'PERCENT_OFF' | 'FIXED_OFF' | 'FREE_DELIVERY' | 'FREE_GIFT';
  scope: string;
  percentBps: number | null;
  fixedMinor: number | null;
  currencyCode: string | null;
  giftProductId: string | null;
  giftVariationId: string | null;
  maxDiscountMinor: number | null;
  minSubtotalMinor: number;
  audience: 'EVERYONE' | 'CUSTOMERS' | 'FIRST_ORDER';
  priority: number;
  combinable: boolean;
  startsAt: string | null;
  endsAt: string | null;
  usageLimit: number | null;
  perCustomerLimit: number | null;
  usedCount: number;
  requiresCoupon: boolean;
  status: 'ACTIVE' | 'INACTIVE';
  marketIds: string[];
  translations: Array<{ language: string; name: string; description?: string | null }>;
  couponCount: number;
}

interface Coupon {
  id: string;
  code: string;
  usageLimit: number | null;
  usedCount: number;
  status: 'ACTIVE' | 'INACTIVE';
}

const KINDS = [
  ['PERCENT_OFF', 'Percentage off'],
  ['FIXED_OFF', 'Fixed amount off'],
  ['FREE_DELIVERY', 'Free delivery'],
  ['FREE_GIFT', 'Free gift'],
] as const;
const AUDIENCES = [
  ['EVERYONE', 'Everyone'],
  ['CUSTOMERS', 'Signed-in customers'],
  ['FIRST_ORDER', 'First order only'],
] as const;
const PAGE_SIZE = 25;

const nameOf = (p: Promotion) =>
  p.translations.find((t) => t.language === 'en')?.name ?? p.translations[0]?.name ?? p.code;

const valueOf = (p: Promotion): string => {
  if (p.kind === 'PERCENT_OFF') return `${(p.percentBps ?? 0) / 100}% off`;
  if (p.kind === 'FIXED_OFF' && p.fixedMinor !== null && p.currencyCode) {
    return `${p.currencyCode} ${fromMinor(p.fixedMinor, p.currencyCode)} off`;
  }
  return words(p.kind);
};

/** Promotions and coupons of the brand (Phase 5 step 5.12). The server applies them to every quote. */
export function PromotionsScreen() {
  const { brandId, ready, api } = useBrandApi('promotions');
  const canManage = useCan('promotions.manage');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Promotion | 'new' | null>(null);

  const list = useQuery({
    queryKey: ['promotions', brandId, q, status, page],
    enabled: !!brandId,
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
      if (q) params.set('q', q);
      if (status) params.set('status', status);
      return api.get<{ items: Promotion[]; total: number }>(`?${params}`);
    },
  });

  return (
    <>
      <PageHeader
        title="Promotions"
        actions={
          canManage && (
            <Button variant="primary" onClick={() => setEditing('new')}>
              Add promotion
            </Button>
          )
        }
      />
      {!brandId ? (
        <NeedsBrand ready={ready} what="Promotions" />
      ) : (
        <>
          <p className="mb-3 max-w-prose text-[13px] text-muted">
            Promotions apply by priority (lowest number first). One that cannot be combined applies
            alone and stops the ones after it. A shopper can add one coupon code to an order.
            Discounts are always worked out by the server when the cart is priced.
          </p>
          <Toolbar>
            <SearchBox
              label="Search promotions"
              placeholder="Code or name"
              onSearch={(v) => {
                setQ(v);
                setPage(1);
              }}
            />
            <SelectField
              compact
              label="Status"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All</option>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
            </SelectField>
          </Toolbar>
          <DataTable
            caption="Promotions"
            rows={list.data?.items}
            rowKey={(p) => p.id}
            loading={list.isPending}
            error={list.isError ? errorMessage(list.error, 'We could not load promotions.') : null}
            onRetry={() => void list.refetch()}
            empty="No promotions yet."
            columns={[
              {
                id: 'name',
                header: 'Promotion',
                cell: (p) => (
                  <button
                    type="button"
                    onClick={() => setEditing(p)}
                    className="text-start font-medium underline-offset-2 hover:underline"
                  >
                    {nameOf(p)}
                    <span className="block text-xs font-normal text-muted">{p.code}</span>
                  </button>
                ),
              },
              { id: 'value', header: 'What it does', cell: valueOf },
              {
                id: 'priority',
                header: 'Priority',
                className: 'text-end',
                cell: (p) => p.priority,
              },
              {
                id: 'rules',
                header: 'Rules',
                cell: (p) =>
                  [
                    p.requiresCoupon ? 'Coupon needed' : 'Automatic',
                    p.combinable ? 'Combinable' : 'Alone',
                  ].join(', '),
              },
              {
                id: 'used',
                header: 'Used',
                className: 'text-end',
                cell: (p) => `${p.usedCount}${p.usageLimit ? ` of ${p.usageLimit}` : ''}`,
              },
              { id: 'status', header: 'Status', cell: (p) => <StatusTag value={p.status} /> },
            ]}
          />
          <Pager page={page} pageSize={PAGE_SIZE} total={list.data?.total ?? 0} onPage={setPage} />
          <PromotionDrawer
            key={editing === null ? 'closed' : editing === 'new' ? 'new' : editing.id}
            promotion={editing}
            canManage={canManage}
            onClose={() => setEditing(null)}
          />
        </>
      )}
    </>
  );
}

function PromotionDrawer({
  promotion,
  canManage,
  onClose,
}: {
  promotion: Promotion | 'new' | null;
  canManage: boolean;
  onClose: () => void;
}) {
  const { brandId, api } = useBrandApi('promotions');
  const queryClient = useQueryClient();
  const { markets } = useBrandPlaces();
  const { products, nameOf: productName } = useProducts(brandId);
  const existing = promotion && promotion !== 'new' ? promotion : null;
  const currencies = [...new Set(markets.flatMap((m) => m.currencies.map((c) => c.currencyCode)))];
  const currency = existing?.currencyCode ?? currencies[0] ?? 'AED';

  const [code, setCode] = useState(existing?.code ?? '');
  const [name, setName] = useState(existing ? nameOf(existing) : '');
  const [kind, setKind] = useState<Promotion['kind']>(existing?.kind ?? 'PERCENT_OFF');
  const [percent, setPercent] = useState(
    existing?.percentBps != null ? String(existing.percentBps / 100) : '',
  );
  const [fixed, setFixed] = useState(
    existing?.fixedMinor != null ? fromMinor(existing.fixedMinor, currency) : '',
  );
  const [cur, setCur] = useState(currency);
  const [maxDiscount, setMaxDiscount] = useState(
    existing?.maxDiscountMinor != null ? fromMinor(existing.maxDiscountMinor, currency) : '',
  );
  const [giftProductId, setGiftProductId] = useState(existing?.giftProductId ?? '');
  const [minSubtotal, setMinSubtotal] = useState(
    existing ? fromMinor(existing.minSubtotalMinor, currency) : '0',
  );
  const [audience, setAudience] = useState<Promotion['audience']>(existing?.audience ?? 'EVERYONE');
  const [priority, setPriority] = useState(String(existing?.priority ?? 100));
  const [combinable, setCombinable] = useState(existing?.combinable ?? false);
  const [requiresCoupon, setRequiresCoupon] = useState(existing?.requiresCoupon ?? false);
  const [startsAt, setStartsAt] = useState(toLocalInput(existing?.startsAt));
  const [endsAt, setEndsAt] = useState(toLocalInput(existing?.endsAt));
  const [usageLimit, setUsageLimit] = useState(existing?.usageLimit?.toString() ?? '');
  const [perCustomer, setPerCustomer] = useState(existing?.perCustomerLimit?.toString() ?? '');
  const [status, setStatus] = useState<Promotion['status']>(existing?.status ?? 'ACTIVE');
  const [marketIds, setMarketIds] = useState<string[]>(existing?.marketIds ?? []);
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: () => {
      if (!code.trim()) throw new Error('Enter a code for the promotion.');
      if (!name.trim()) throw new Error('Give the promotion a name.');
      const prio = toInt(priority);
      if (prio === null) throw new Error('Priority is a whole number, lowest first.');
      const money = (text: string, what: string) => {
        const v = toMinor(text, cur);
        if (v === null) throw new Error(`Enter ${what} as an amount, for example 25 or 25.50.`);
        return v;
      };
      let percentBps: number | null = null;
      if (kind === 'PERCENT_OFF') {
        const n = Number(percent);
        if (!(n > 0 && n <= 100)) throw new Error('Enter the percentage off, between 0 and 100.');
        percentBps = Math.round(n * 100);
      }
      const limit = (text: string, what: string) => {
        if (!text.trim()) return null;
        const v = toInt(text);
        if (!v) throw new Error(`${what} must be a whole number above zero.`);
        return v;
      };
      const translations = [
        ...(existing?.translations.filter((t) => t.language !== 'en') ?? []),
        { language: 'en', name: name.trim() },
      ];
      const body = {
        code: code.trim(),
        kind,
        percentBps,
        fixedMinor: kind === 'FIXED_OFF' ? money(fixed, 'the amount off') : null,
        currencyCode: kind === 'FIXED_OFF' ? cur : null,
        maxDiscountMinor:
          kind === 'PERCENT_OFF' && maxDiscount.trim()
            ? money(maxDiscount, 'the largest discount')
            : null,
        giftProductId: kind === 'FREE_GIFT' ? giftProductId || null : null,
        minSubtotalMinor: money(minSubtotal || '0', 'the minimum order'),
        audience,
        priority: prio,
        combinable,
        requiresCoupon,
        startsAt: fromLocalInput(startsAt),
        endsAt: fromLocalInput(endsAt),
        usageLimit: limit(usageLimit, 'The usage limit'),
        perCustomerLimit: limit(perCustomer, 'The per-customer limit'),
        status,
        marketIds,
        translations,
      };
      return existing ? api.patch(existing.id, body) : api.post('', body);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['promotions', brandId] });
      onClose();
    },
    onError: (e) => setError(failure(e)),
  });

  return (
    <Drawer
      open={promotion !== null}
      title={existing ? 'Edit promotion' : 'Add promotion'}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{canManage ? 'Cancel' : 'Close'}</Button>
          {canManage && (
            <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
              Save promotion
            </Button>
          )}
        </>
      }
    >
      {error && (
        <Alert tone="danger" className="mb-4">
          {error}
        </Alert>
      )}
      {existing && existing.scope !== 'ORDER' && (
        <Alert tone="info" className="mb-4">
          This promotion applies to selected products, categories or collections. Those targets are
          kept as they are.
        </Alert>
      )}
      <TextField
        label="Name"
        disabled={!canManage}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <TextField
        label="Code"
        help="Used in reports and orders. Letters, numbers and dashes."
        disabled={!canManage}
        value={code}
        onChange={(e) => setCode(e.target.value)}
      />
      <SelectField
        label="What it does"
        value={kind}
        disabled={!canManage}
        onChange={(e) => setKind(e.target.value as Promotion['kind'])}
      >
        {KINDS.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </SelectField>
      {kind === 'PERCENT_OFF' && (
        <>
          <TextField
            label="Percentage off"
            inputMode="decimal"
            disabled={!canManage}
            value={percent}
            onChange={(e) => setPercent(e.target.value)}
          />
          <TextField
            label={`Largest discount (${cur}, optional)`}
            inputMode="decimal"
            disabled={!canManage}
            value={maxDiscount}
            onChange={(e) => setMaxDiscount(e.target.value)}
          />
        </>
      )}
      {kind === 'FIXED_OFF' && (
        <>
          <SelectField
            label="Currency"
            value={cur}
            disabled={!canManage}
            onChange={(e) => setCur(e.target.value)}
          >
            {(currencies.length ? currencies : [cur]).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </SelectField>
          <TextField
            label="Amount off"
            inputMode="decimal"
            disabled={!canManage}
            value={fixed}
            onChange={(e) => setFixed(e.target.value)}
          />
        </>
      )}
      {kind === 'FREE_GIFT' && (
        <SelectField
          label="Gift product"
          help="Added to the cart at no charge. It takes its own stock."
          value={giftProductId}
          disabled={!canManage}
          onChange={(e) => setGiftProductId(e.target.value)}
        >
          <option value="">Choose a product</option>
          {products.map((p) => (
            <option key={p.id} value={p.id}>
              {productName(p.id)}
            </option>
          ))}
        </SelectField>
      )}
      <TextField
        label={`Minimum order (${cur})`}
        inputMode="decimal"
        disabled={!canManage}
        value={minSubtotal}
        onChange={(e) => setMinSubtotal(e.target.value)}
      />
      <SelectField
        label="Open to"
        value={audience}
        disabled={!canManage}
        onChange={(e) => setAudience(e.target.value as Promotion['audience'])}
      >
        {AUDIENCES.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </SelectField>
      <TextField
        label="Priority"
        help="Lowest number applies first."
        inputMode="numeric"
        disabled={!canManage}
        value={priority}
        onChange={(e) => setPriority(e.target.value)}
      />
      <Checkbox
        label="Needs a coupon code"
        checked={requiresCoupon}
        disabled={!canManage}
        onChange={(e) => setRequiresCoupon(e.target.checked)}
      />
      <Checkbox
        label="Can be combined with other promotions"
        checked={combinable}
        disabled={!canManage}
        onChange={(e) => setCombinable(e.target.checked)}
      />
      <TextField
        label="Starts (optional)"
        type="datetime-local"
        disabled={!canManage}
        value={startsAt}
        onChange={(e) => setStartsAt(e.target.value)}
      />
      <TextField
        label="Ends (optional)"
        type="datetime-local"
        disabled={!canManage}
        value={endsAt}
        onChange={(e) => setEndsAt(e.target.value)}
      />
      <TextField
        label="Total uses allowed (optional)"
        inputMode="numeric"
        disabled={!canManage}
        value={usageLimit}
        onChange={(e) => setUsageLimit(e.target.value)}
      />
      <TextField
        label="Uses per customer (optional)"
        inputMode="numeric"
        disabled={!canManage}
        value={perCustomer}
        onChange={(e) => setPerCustomer(e.target.value)}
      />
      <fieldset className="mt-4">
        <legend className="mb-1 text-[13px] font-medium">Markets</legend>
        {markets.map((m) => (
          <Checkbox
            key={m.id}
            label={`${m.country.name} (${m.code})`}
            checked={marketIds.includes(m.id)}
            disabled={!canManage}
            onChange={(e) =>
              setMarketIds((ids) =>
                e.target.checked ? [...ids, m.id] : ids.filter((id) => id !== m.id),
              )
            }
          />
        ))}
        <p className="mt-2 text-xs text-muted">With none ticked, it applies in every market.</p>
      </fieldset>
      <SelectField
        label="Status"
        value={status}
        disabled={!canManage}
        onChange={(e) => setStatus(e.target.value as Promotion['status'])}
      >
        <option value="ACTIVE">Active</option>
        <option value="INACTIVE">Inactive</option>
      </SelectField>
      {existing && <Coupons promotionId={existing.id} canManage={canManage} />}
    </Drawer>
  );
}

function Coupons({ promotionId, canManage }: { promotionId: string; canManage: boolean }) {
  const { brandId, api } = useBrandApi('promotions');
  const queryClient = useQueryClient();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const coupons = useQuery({
    queryKey: ['promotions', brandId, promotionId, 'coupons'],
    enabled: !!brandId,
    queryFn: () => api.get<Coupon[]>(`${promotionId}/coupons`),
  });
  const add = useMutation({
    mutationFn: () => api.post(`${promotionId}/coupons`, { code: code.trim().toUpperCase() }),
    onSuccess: async () => {
      setCode('');
      setError(null);
      await queryClient.invalidateQueries({ queryKey: ['promotions', brandId] });
    },
    onError: (e) => setError(failure(e)),
  });
  const toggle = useMutation({
    mutationFn: (c: Coupon) =>
      api.patch(`${promotionId}/coupons/${c.id}`, {
        status: c.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE',
      }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ['promotions', brandId, promotionId] }),
    onError: (e) => setError(failure(e)),
  });

  return (
    <section aria-labelledby="coupons-title" className="mt-8 border-t border-line pt-4">
      <h3 id="coupons-title" className="mb-2 text-[13px] font-semibold">
        Coupon codes
      </h3>
      {error && (
        <Alert tone="danger" className="mb-3">
          {error}
        </Alert>
      )}
      {coupons.data?.length === 0 && <p className="text-xs text-muted">No coupon codes yet.</p>}
      <ul className="text-[13px]">
        {coupons.data?.map((c) => (
          <li key={c.id} className="flex items-center justify-between border-b border-line py-1.5">
            <span>
              <code>{c.code}</code>
              <span className="ms-2 text-xs text-muted">
                used {c.usedCount}
                {c.usageLimit ? ` of ${c.usageLimit}` : ''}, {c.status.toLowerCase()}
              </span>
            </span>
            {canManage && (
              <Button variant="quiet" onClick={() => toggle.mutate(c)}>
                {c.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {canManage && (
        <div className="mt-3 flex items-end gap-2">
          <div className="flex-1">
            <TextField
              label="New coupon code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </div>
          <Button busy={add.isPending} onClick={() => add.mutate()}>
            Add code
          </Button>
        </div>
      )}
    </section>
  );
}
