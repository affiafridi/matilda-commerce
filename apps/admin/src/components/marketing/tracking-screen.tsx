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
  const [saved, setSaved] = useState<string | null>(null);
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
      <PageHeader
        title="Tracking"
        lede="Connect Google Analytics, Google Tag Manager and the Meta Pixel to the website. They run only for visitors who accept cookies in the consent banner."
      />
      {!brandId ? (
        <NeedsBrand ready={ready} what="Tracking settings" />
      ) : (
        <>
          <Toolbar>
            <MarketField
              value={marketId}
              onChange={(v) => {
                setSaved(null);
                setMarketId(v);
              }}
            />
          </Toolbar>
          <div>
            {list.isError && <Alert tone="danger">{problemText(list.error)}</Alert>}
            {saved && (
              <Alert tone="ok" className="mb-4">
                {saved}
              </Alert>
            )}
            {list.data && (
              <Settings
                key={`${brandId}:${marketId}:${list.dataUpdatedAt}`}
                brandId={brandId}
                marketId={marketId}
                versions={list.data}
                setSaved={setSaved}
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
  setSaved,
}: {
  brandId: string;
  marketId: string | null;
  versions: Config[];
  /** Kept by the screen: this form is rebuilt after every save. */
  setSaved: (text: string | null) => void;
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
    mutationFn: ({ work }: { work: () => Promise<unknown>; done: string }) => work(),
    onSuccess: async (_r, { done }) => {
      setError(null);
      setSaved(done);
      await queryClient.invalidateQueries({ queryKey: ['tracking', brandId] });
    },
    onError: (e) => {
      setSaved(null);
      setError(problemText(e));
    },
  });
  // Left empty, a stored key is kept; ticking "remove" deletes it.
  const secret = (text: string, drop: boolean) => (drop ? null : text.trim() || undefined);
  const save = () =>
    change.mutate({
      done: 'Tracking settings saved.',
      work: () =>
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
    });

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
      <Section
        title="Tracking codes"
        description="Paste the ID from each service you use. Leave a field empty to not use that service."
      >
        <div className="grid items-start gap-4 sm:grid-cols-3 [&>*]:!mt-0">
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
            placeholder="123456789012345"
            inputMode="numeric"
            disabled={!canManage}
            value={pixel}
            onChange={(e) => setPixel(e.target.value)}
          />
        </div>
      </Section>
      <Section
        title="Server keys (optional)"
        description="Only needed to also send confirmed purchases from the server, so they are counted when a browser blocks the tracking code. Sent only for visitors who accepted cookies. Keys are encrypted and never shown again."
      >
        <div className="grid items-start gap-4 sm:grid-cols-2 [&>*]:!mt-0">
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
      </Section>
      <div className="mb-8 flex flex-wrap items-center gap-x-6 gap-y-3">
        <Checkbox
          label="Tracking is switched on"
          help="Untick to stop all tracking on the website without losing the codes."
          checked={enabled}
          disabled={!canManage}
          onChange={(e) => setEnabled(e.target.checked)}
        />
        {canManage && (
          <Button variant="primary" busy={change.isPending} onClick={save}>
            Save tracking settings
          </Button>
        )}
      </div>
      <h2 className="mb-2 text-sm font-semibold text-ink">Saved versions</h2>
      <p className="mb-3 max-w-prose text-xs text-muted">
        Every save is kept. Only one version is used at a time; switch back to an earlier one if a
        change went wrong.
      </p>
      <DataTable
        caption="Saved versions"
        rows={versions}
        rowKey={(v) => v.id}
        empty="Nothing saved yet."
        columns={[
          { id: 'version', header: 'Version', cell: (v) => v.version },
          {
            id: 'ids',
            header: 'Codes',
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
                  onClick={() =>
                    change.mutate({
                      done: v.enabled
                        ? `Version ${v.version} switched off.`
                        : `Version ${v.version} is now in use.`,
                      work: () => api.patch(v.id, { enabled: !v.enabled }),
                    })
                  }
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
