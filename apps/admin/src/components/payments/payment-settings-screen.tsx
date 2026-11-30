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
  const [editing, setEditing] = useState(false);
  const [switching, setSwitching] = useState<PaymentConfig | null>(null);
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

  return (
    <>
      <PageHeader
        title="Payment settings"
        actions={
          canManage &&
          marketId && (
            <Button variant="primary" onClick={() => setEditing(true)}>
              New version
            </Button>
          )
        }
      />
      {!brandId ? (
        <NeedsBrand ready={ready} what="Payment settings" />
      ) : (
        <>
          <p className="mb-3 max-w-prose text-[13px] text-muted">
            Each brand and market has its own payment methods. Saving a method creates a new version
            and switches the previous one off; payments already made keep the version they were
            taken with. Credentials are encrypted and cannot be read back.
          </p>
          {error && (
            <Alert tone="danger" className="mb-3">
              {error}
            </Alert>
          )}
          <Toolbar>
            <MarketSelect markets={markets} value={marketId} onChange={setMarketId} />
          </Toolbar>
          <DataTable
            caption="Payment configurations"
            rows={list.data?.items}
            rowKey={(c) => c.id}
            loading={list.isPending && !!marketId}
            error={list.isError ? errorMessage(list.error, 'We could not load settings.') : null}
            onRetry={() => void list.refetch()}
            empty="No payment methods are set up for this market yet."
            columns={[
              { id: 'provider', header: 'Method', cell: (c) => providerLabel(c.provider) },
              { id: 'version', header: 'Version', className: 'text-end', cell: (c) => c.version },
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
                    ? `${c.codZoneIds.length} zone(s)${c.codMaxOrderMinor ? `, up to ${currency} ${fromMinor(c.codMaxOrderMinor, currency)}` : ''}`
                    : '—',
              },
              { id: 'saved', header: 'Saved', cell: (c) => formatDateTime(c.createdAt) },
              {
                id: 'act',
                header: 'Actions',
                cell: (c) =>
                  canManage && c.status === 'ACTIVE' ? (
                    <Button variant="quiet" onClick={() => setSwitching(c)}>
                      Switch off
                    </Button>
                  ) : null,
              },
            ]}
          />
          {marketId && (
            <ConfigDrawer
              key={editing ? 'open' : 'closed'}
              open={editing}
              marketId={marketId}
              currency={currency}
              zones={zones.data ?? []}
              onClose={() => setEditing(false)}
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
  marketId,
  currency,
  zones,
  onClose,
}: {
  open: boolean;
  marketId: string;
  currency: string;
  zones: Zone[];
  onClose: () => void;
}) {
  const { brandId, api } = useBrandApi('payment-configs');
  const queryClient = useQueryClient();
  const [provider, setProvider] = useState<PaymentConfig['provider']>('COD');
  const [name, setName] = useState('');
  const [merchantId, setMerchantId] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [workingKey, setWorkingKey] = useState('');
  const [testMode, setTestMode] = useState(true);
  const [zoneIds, setZoneIds] = useState<string[]>([]);
  const [maxOrder, setMaxOrder] = useState('');
  const [error, setError] = useState<string | null>(null);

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
      title="New payment settings version"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
            Save version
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
        onChange={(e) => setProvider(e.target.value as PaymentConfig['provider'])}
      >
        {PROVIDERS.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </SelectField>
      <TextField
        label="Name shown to shoppers"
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
            help="Encrypted when saved. It cannot be shown again."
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
        Saving makes this the live {providerLabel(provider)} setting for the market and switches the
        previous version off.
      </p>
    </Drawer>
  );
}
