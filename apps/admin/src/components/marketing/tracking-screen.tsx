'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { TrackingIds } from '@matilda/validation';
import { useState } from 'react';
import { MarketField } from '@/components/content/shared';
import { Checkbox, DataTable, PageHeader, Section, StatusTag, Toolbar } from '@/components/ui/kit';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { useCan } from '@/lib/auth';
import { problemText } from '@/lib/content';
import { NeedsBrand, useBrandApi } from '@/lib/ops';
import { formatDateTime } from '@/lib/forms';

interface Config {
  id: string;
  version: number;
  enabled: boolean;
  ids: TrackingIds;
  hasGaApiSecret: boolean;
  hasMetaAccessToken: boolean;
  createdAt: string;
}

export function TrackingScreen() {
  const { brandId, ready, api } = useBrandApi('tracking');
  const [marketId, setMarketId] = useState<string | null>(null);
  const list = useQuery({
    queryKey: ['tracking', brandId, marketId],
    enabled: !!brandId,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnMount: 'always',
    queryFn: async () =>
      (await api.get<{ items: Config[] }>(marketId ? `?marketId=${marketId}` : '')).items,
  });
  return (
    <>
      <PageHeader title="Tracking" />
      {!brandId ? (
        <NeedsBrand ready={ready} what="Tracking settings" />
      ) : (
        <>
          <Toolbar>
            <MarketField value={marketId} onChange={setMarketId} />
          </Toolbar>
          <div>
            {list.isError && <Alert tone="danger">{problemText(list.error)}</Alert>}
            {list.data && (
              <Settings
                key={`${brandId}:${marketId}:${list.dataUpdatedAt}`}
                brandId={brandId}
                marketId={marketId}
                versions={list.data}
              />
            )}
          </div>
        </>
      )}
    </>
  );
}

function Settings({
  brandId,
  marketId,
  versions,
}: {
  brandId: string;
  marketId: string | null;
  versions: Config[];
}) {
  const { api } = useBrandApi('tracking');
  const queryClient = useQueryClient();
  const canManage = useCan('tracking.manage');
  const latest = versions.find((v) => v.enabled) ?? versions[0];
  const [ga4, setGa4] = useState(latest?.ids.GA4 ?? '');
  const [gtm, setGtm] = useState(latest?.ids.GTM ?? '');
  const [pixel, setPixel] = useState(latest?.ids.META_PIXEL ?? '');
  const [enabled, setEnabled] = useState(latest?.enabled ?? true);
  const [gaSecret, setGaSecret] = useState('');
  const [metaToken, setMetaToken] = useState('');
  const [dropGa, setDropGa] = useState(false);
  const [dropMeta, setDropMeta] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const change = useMutation({
    mutationFn: (work: () => Promise<unknown>) => work(),
    onSuccess: async () => {
      setError(null);
      await queryClient.invalidateQueries({ queryKey: ['tracking', brandId] });
    },
    onError: (e) => setError(problemText(e)),
  });
  // Left empty, a stored key is kept; ticking "remove" deletes it.
  const secret = (text: string, drop: boolean) => (drop ? null : text.trim() || undefined);
  const save = () =>
    change.mutate(() =>
      api.post('', {
        marketId,
        enabled,
        ids: {
          ...(ga4.trim() && { GA4: ga4.trim() }),
          ...(gtm.trim() && { GTM: gtm.trim() }),
          ...(pixel.trim() && { META_PIXEL: pixel.trim() }),
        },
        secrets: {
          gaApiSecret: secret(gaSecret, dropGa),
          metaAccessToken: secret(metaToken, dropMeta),
        },
      }),
    );

  const key = (
    label: string,
    value: string,
    set: (v: string) => void,
    stored: boolean,
    drop: boolean,
    setDrop: (v: boolean) => void,
  ) => (
    <div>
      <TextField
        label={label}
        type="password"
        autoComplete="off"
        help={stored ? 'A key is stored. Leave empty to keep it.' : 'No key stored.'}
        disabled={!canManage || drop}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
      {stored && canManage && (
        <Checkbox
          label={`Remove the stored key: ${label}`}
          checked={drop}
          onChange={(e) => setDrop(e.target.checked)}
        />
      )}
    </div>
  );

  return (
    <>
      {error && (
        <Alert tone="danger" className="mb-4">
          {error}
        </Alert>
      )}
      <Section title="Identifiers">
        <div className="grid items-start gap-4 sm:grid-cols-2 [&>*]:!mt-0">
          <TextField
            label="Google Analytics measurement ID"
            placeholder="G-XXXXXXX"
            disabled={!canManage}
            value={ga4}
            onChange={(e) => setGa4(e.target.value)}
          />
          <TextField
            label="Google Tag Manager ID"
            placeholder="GTM-XXXXXXX"
            disabled={!canManage}
            value={gtm}
            onChange={(e) => setGtm(e.target.value)}
          />
          <TextField
            label="Meta Pixel ID"
            inputMode="numeric"
            disabled={!canManage}
            value={pixel}
            onChange={(e) => setPixel(e.target.value)}
          />
          {key(
            'Analytics API secret',
            gaSecret,
            setGaSecret,
            !!latest?.hasGaApiSecret,
            dropGa,
            setDropGa,
          )}
          {key(
            'Meta access token',
            metaToken,
            setMetaToken,
            !!latest?.hasMetaAccessToken,
            dropMeta,
            setDropMeta,
          )}
        </div>
        <Checkbox
          label="Use these settings"
          checked={enabled}
          disabled={!canManage}
          onChange={(e) => setEnabled(e.target.checked)}
        />
        {canManage && (
          <Button variant="primary" className="mt-4" busy={change.isPending} onClick={save}>
            Save tracking settings
          </Button>
        )}
      </Section>
      <DataTable
        caption="Versions"
        rows={versions}
        rowKey={(v) => v.id}
        empty="Nothing saved for this place yet."
        columns={[
          { id: 'version', header: 'Version', cell: (v) => v.version },
          {
            id: 'ids',
            header: 'Identifiers',
            cell: (v) => Object.values(v.ids).join(', ') || 'None',
          },
          { id: 'at', header: 'Saved', cell: (v) => formatDateTime(v.createdAt) },
          {
            id: 'state',
            header: 'Status',
            cell: (v) => <StatusTag value={v.enabled ? 'ACTIVE' : 'INACTIVE'} />,
          },
          {
            id: 'switch',
            header: 'Switch',
            hideHeader: true,
            className: 'text-end',
            cell: (v) =>
              canManage && (
                <Button
                  onClick={() => change.mutate(() => api.patch(v.id, { enabled: !v.enabled }))}
                >
                  {v.enabled ? 'Switch off' : 'Use'} version {v.version}
                </Button>
              ),
          },
        ]}
      />
    </>
  );
}
