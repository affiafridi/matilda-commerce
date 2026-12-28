'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  Checkbox,
  DataTable,
  Drawer,
  PageHeader,
  SelectField,
  StatusTag,
  Toolbar,
} from '@/components/ui/kit';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { errorMessage, useCan } from '@/lib/auth';
import { fromMinor, toMinor } from '@/lib/catalog';
import { formatDateTime } from '@/lib/forms';
import { NeedsBrand, useBrandApi } from '@/lib/ops';
import {
  MarketSelect,
  type Zone,
  failure,
  useDeliveryMarket,
  useZones,
  zoneName,
} from '@/components/delivery/shared';

interface PaymentConfig {
  id: string;
  marketId: string;
  provider: 'CCAVENUE' | 'COD' | 'MANUAL';
  version: number;
  status: 'ACTIVE' | 'INACTIVE';
  displayName: Record<string, string>;
  enabledMethods: string[];
  testMode: boolean;
  hasCredentials: boolean;
  credentialsLast4: string | null;
  codZoneIds: string[];
  codMaxOrderMinor: number | null;
  createdAt: string;
}

const PROVIDERS = [
  ['CCAVENUE', 'Card payments (CCAvenue)'],
  ['COD', 'Cash on delivery'],
  ['MANUAL', 'Manual payments (recorded by staff)'],
] as const;
const providerLabel = (p: string) => PROVIDERS.find(([v]) => v === p)?.[1] ?? p;
/** The method's name inside a sentence: "cash on delivery", "card payments (CCAvenue)". */
const inSentence = (p: string) => providerLabel(p).replace(/^./, (c) => c.toLowerCase());

/**
 * Payment settings per market (Phase 5 step 5.12, D5-08). Every save is a new version and the
 * older one is switched off but kept for refunds. Credentials are written here and never shown
 * again: only the last characters of the key remain visible. Changing needs a fresh two-factor code.
 */
export function PaymentSettingsScreen() {
  const { brandId, ready, api } = useBrandApi('payment-configs');
  const { markets, market, marketId, setMarketId } = useDeliveryMarket();
  const canManage = useCan('settings.manage_payments');
  const queryClient = useQueryClient();
  const zones = useZones(marketId);
  const [editing, setEditing] = useState<PaymentConfig['provider'] | null>(null);
  const [switching, setSwitching] = useState<PaymentConfig | null>(null);
  const [showOld, setShowOld] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const list = useQuery({
    queryKey: ['payment-configs', brandId, marketId],
    enabled: !!brandId && !!marketId,
    queryFn: () => api.get<{ items: PaymentConfig[] }>(`?marketId=${marketId}`),
  });
  const switchOff = useMutation({
    mutationFn: (id: string) => api.patch(id, { status: 'INACTIVE' }),
    onSuccess: async () => {
      setSwitching(null);
      await queryClient.invalidateQueries({ queryKey: ['payment-configs', brandId] });
    },
    onError: (e) => {
      setSwitching(null);
      setError(failure(e));
    },
  });
  const currency = market?.currencies.find((c) => c.isDefault)?.currencyCode ?? 'AED';
  const items = list.data?.items;
  const live = items?.filter((c) => c.status === 'ACTIVE') ?? [];
  const oldCount = (items?.length ?? 0) - live.length;
  const rows = showOld ? items : items && live;

  return (
    <>
      <PageHeader
        title="Payment settings"
        lede="The ways shoppers can pay in each market. To change a method, set it up again: the new settings replace the old ones, which are kept for refunds."
        actions={
          canManage &&
          marketId && (
            <Button
              variant="primary"
              onClick={() =>
                setEditing(
                  PROVIDERS.find(([p]) => !live.some((c) => c.provider === p))?.[0] ?? 'COD',
                )
              }
            >
              Set up a payment method
            </Button>
          )
        }
      />
      {!brandId ? (
        <NeedsBrand ready={ready} what="Payment settings" />
      ) : (
        <>
          {error && (
            <Alert tone="danger" className="mb-3">
              {error}
            </Alert>
          )}
          <Toolbar>
            <MarketSelect markets={markets} value={marketId} onChange={setMarketId} />
            {oldCount > 0 && (
              <Checkbox
                label={`Show replaced settings (${oldCount})`}
                checked={showOld}
                onChange={(e) => setShowOld(e.target.checked)}
              />
            )}
          </Toolbar>
          <DataTable
            caption="Payment methods"
            rows={rows}
            rowKey={(c) => c.id}
            loading={list.isPending && !!marketId}
            error={list.isError ? errorMessage(list.error, 'We could not load settings.') : null}
            onRetry={() => void list.refetch()}
            empty="No payment methods are set up for this market yet. Shoppers cannot check out until one is."
            columns={[
              {
                id: 'provider',
                header: 'Method',
                className: 'whitespace-nowrap',
                cell: (c) => {
                  const shown = c.displayName.en?.trim() || providerLabel(c.provider);
                  return (
                    <>
                      <span className="font-medium">{shown}</span>
                      {shown !== providerLabel(c.provider) && (
                        <span className="block text-xs text-muted">
                          {providerLabel(c.provider)}
                        </span>
                      )}
                    </>
                  );
                },
              },
              { id: 'status', header: 'Status', cell: (c) => <StatusTag value={c.status} /> },
              {
                id: 'mode',
                header: 'Mode',
                cell: (c) => (c.provider === 'CCAVENUE' ? (c.testMode ? 'Test' : 'Live') : '—'),
              },
              {
                id: 'creds',
                header: 'Credentials',
                cell: (c) =>
                  c.hasCredentials ? `Saved, key ends in ${c.credentialsLast4 ?? '····'}` : '—',
              },
              {
                id: 'cod',
                header: 'Cash on delivery',
                cell: (c) =>
                  c.provider === 'COD'
                    ? `${c.codZoneIds.length} ${c.codZoneIds.length === 1 ? 'zone' : 'zones'}${c.codMaxOrderMinor ? `, up to ${currency} ${fromMinor(c.codMaxOrderMinor, currency)}` : ''}`
                    : '—',
              },
              { id: 'saved', header: 'Saved', cell: (c) => formatDateTime(c.createdAt) },
              {
                id: 'act',
                header: 'Actions',
                hideHeader: true,
                className: 'text-end whitespace-nowrap',
                cell: (c) =>
                  canManage && c.status === 'ACTIVE' ? (
                    <span className="inline-flex gap-1">
                      <Button variant="quiet" onClick={() => setEditing(c.provider)}>
                        Change
                      </Button>
                      <Button variant="quiet" onClick={() => setSwitching(c)}>
                        Switch off
                      </Button>
                    </span>
                  ) : null,
              },
            ]}
          />
          {marketId && (
            <ConfigDrawer
              key={editing ?? 'closed'}
              open={editing !== null}
              initialProvider={editing ?? 'COD'}
              live={live}
              marketId={marketId}
              currency={currency}
              zones={zones.data ?? []}
              onClose={() => setEditing(null)}
            />
          )}
          <ConfirmDialog
            open={switching !== null}
            title="Switch this method off?"
            confirmLabel="Switch off"
            danger
            busy={switchOff.isPending}
            onConfirm={() => switching && switchOff.mutate(switching.id)}
            onCancel={() => setSwitching(null)}
          >
            Shoppers will no longer be offered {switching ? providerLabel(switching.provider) : ''}{' '}
            in this market. Payments already taken are not affected.
          </ConfirmDialog>
        </>
      )}
    </>
  );
}

function ConfigDrawer({
  open,
  initialProvider,
  live,
  marketId,
  currency,
  zones,
  onClose,
}: {
  open: boolean;
  initialProvider: PaymentConfig['provider'];
  live: PaymentConfig[];
  marketId: string;
  currency: string;
  zones: Zone[];
  onClose: () => void;
}) {
  const { brandId, api } = useBrandApi('payment-configs');
  const queryClient = useQueryClient();
  // The drawer starts from the method's live settings, so changing one thing does not mean typing
  // everything again. Card credentials are never sent back, so they are always typed fresh.
  const start = live.find((c) => c.provider === initialProvider);
  const [provider, setProvider] = useState(initialProvider);
  const [name, setName] = useState(start?.displayName.en ?? '');
  const [merchantId, setMerchantId] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [workingKey, setWorkingKey] = useState('');
  const [testMode, setTestMode] = useState(start?.testMode ?? true);
  const [zoneIds, setZoneIds] = useState<string[]>(start?.codZoneIds ?? []);
  const [maxOrder, setMaxOrder] = useState(
    start?.codMaxOrderMinor ? fromMinor(start.codMaxOrderMinor, currency) : '',
  );
  const [error, setError] = useState<string | null>(null);
  const current = live.find((c) => c.provider === provider);
  const choose = (p: PaymentConfig['provider']) => {
    const from = live.find((c) => c.provider === p);
    setProvider(p);
    setName(from?.displayName.en ?? '');
    setTestMode(from?.testMode ?? true);
    setZoneIds(from?.codZoneIds ?? []);
    setMaxOrder(from?.codMaxOrderMinor ? fromMinor(from.codMaxOrderMinor, currency) : '');
  };

  const save = useMutation({
    mutationFn: () => {
      if (!name.trim()) throw new Error('Give the method a name shoppers will see.');
      const max = maxOrder.trim() ? toMinor(maxOrder, currency) : null;
      if (maxOrder.trim() && !max) throw new Error('Enter the order limit as an amount.');
      if (
        provider === 'CCAVENUE' &&
        !(merchantId.trim() && accessCode.trim() && workingKey.trim())
      ) {
        throw new Error('Enter the merchant id, access code and working key.');
      }
      return api.post('', {
        marketId,
        provider,
        displayName: { en: name.trim() },
        testMode,
        ...(provider === 'CCAVENUE'
          ? {
              credentials: {
                merchantId: merchantId.trim(),
                accessCode: accessCode.trim(),
                workingKey: workingKey.trim(),
              },
            }
          : {}),
        ...(provider === 'COD' ? { codZoneIds: zoneIds, codMaxOrderMinor: max } : {}),
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['payment-configs', brandId] });
      onClose();
    },
    onError: (e) => setError(failure(e)),
  });

  return (
    <Drawer
      open={open}
      title={current ? `Change ${inSentence(provider)}` : 'Set up a payment method'}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
            {current ? 'Save changes' : 'Switch on'}
          </Button>
        </>
      }
    >
      {error && (
        <Alert tone="danger" className="mb-4">
          {error}
        </Alert>
      )}
      <SelectField
        label="Method"
        value={provider}
        onChange={(e) => choose(e.target.value as PaymentConfig['provider'])}
      >
        {PROVIDERS.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
            {live.some((c) => c.provider === v) ? ' (on now)' : ''}
          </option>
        ))}
      </SelectField>
      <TextField
        label="Name shown to shoppers"
        placeholder={provider === 'COD' ? 'Cash on delivery' : 'Pay by card'}
        help="Shown at checkout as the payment choice."
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      {provider === 'CCAVENUE' && (
        <>
          <TextField
            label="Merchant id"
            autoComplete="off"
            value={merchantId}
            onChange={(e) => setMerchantId(e.target.value)}
          />
          <TextField
            label="Access code"
            autoComplete="off"
            value={accessCode}
            onChange={(e) => setAccessCode(e.target.value)}
          />
          <TextField
            label="Working key"
            type="password"
            autoComplete="off"
            help={
              current?.hasCredentials
                ? `Saved key ends in ${current.credentialsLast4 ?? '····'}. Enter all three again to change anything: keys are encrypted and never shown.`
                : 'Encrypted when saved. It cannot be shown again.'
            }
            value={workingKey}
            onChange={(e) => setWorkingKey(e.target.value)}
          />
          <Checkbox
            label="Test mode"
            help="Use the gateway's test account. Switch off only with live credentials."
            checked={testMode}
            onChange={(e) => setTestMode(e.target.checked)}
          />
        </>
      )}
      {provider === 'COD' && (
        <>
          <TextField
            label={`Highest order total (${currency}, optional)`}
            inputMode="decimal"
            help="Cash on delivery is refused above this amount."
            value={maxOrder}
            onChange={(e) => setMaxOrder(e.target.value)}
          />
          <fieldset className="mt-4">
            <legend className="mb-1 text-[13px] font-medium">
              Delivery zones where it is offered
            </legend>
            {zones.length === 0 && (
              <p className="text-xs text-muted">This market has no delivery zones yet.</p>
            )}
            {zones.map((z) => (
              <Checkbox
                key={z.id}
                label={zoneName(z)}
                checked={zoneIds.includes(z.id)}
                onChange={(e) =>
                  setZoneIds((ids) =>
                    e.target.checked ? [...ids, z.id] : ids.filter((id) => id !== z.id),
                  )
                }
              />
            ))}
            <p className="mt-2 text-xs text-muted">
              With no zone ticked, cash on delivery is offered nowhere.
            </p>
          </fieldset>
        </>
      )}
      <p className="mt-6 text-xs text-muted">
        {current
          ? `Saving replaces the current ${inSentence(provider)} settings for this market. The old settings are kept for refunds of earlier payments.`
          : `Saving offers ${inSentence(provider)} to shoppers in this market straight away.`}
      </p>
    </Drawer>
  );
}
