'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { RobotsRule } from '@matilda/validation';
import { useState } from 'react';
import { MarketField } from '@/components/content/shared';
import { MarketSelect } from '@/components/delivery/shared';
import {
  Checkbox,
  DataTable,
  Drawer,
  Fields,
  PageHeader,
  Section,
  SelectField,
  StatusTag,
} from '@/components/ui/kit';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { useCan } from '@/lib/auth';
import { LANGUAGES } from '@/lib/catalog';
import { problemText } from '@/lib/content';
import { NeedsBrand, useBrandApi, useBrandPlaces, useMarketChoice } from '@/lib/ops';
import { formatDateTime } from '@/lib/forms';

const languageName = (code: string) => LANGUAGES.find((l) => l.code === code)?.name ?? code;

interface Run {
  id: string;
  status: string;
  itemCount: number;
  skippedCount: number;
  problems: Array<{ name: string; missing: string[] }> | null;
  startedAt: string;
}
interface Feed {
  id: string;
  marketId: string;
  language: string;
  enabled: boolean;
  includeOutOfStock: boolean;
  lastRun: Run | null;
}

export function FeedsScreen() {
  const { brandId, ready } = useBrandApi('feeds');
  return (
    <>
      <PageHeader
        title="Product feed and robots"
        lede="The product list shared with Google Shopping, and the rules that tell search engines which pages to read."
      />
      {!brandId ? (
        <NeedsBrand ready={ready} what="Feeds" />
      ) : (
        <>
          <Feeds brandId={brandId} />
          <Robots brandId={brandId} />
        </>
      )}
    </>
  );
}

function Feeds({ brandId }: { brandId: string }) {
  const { api } = useBrandApi('feeds');
  const queryClient = useQueryClient();
  const canPublish = useCan('seo.publish');
  const canRun = useCan('seo.edit');
  const { markets } = useBrandPlaces();
  const { marketId, setMarketId } = useMarketChoice();
  const offered = markets.find((m) => m.id === marketId)?.languages ?? [];
  const [picked, setPicked] = useState('');
  const language = offered.some((l) => l.languageCode === picked)
    ? picked
    : (offered[0]?.languageCode ?? 'en');
  const [includeOutOfStock, setIncludeOutOfStock] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [runsOf, setRunsOf] = useState<Feed | null>(null);

  const list = useQuery({
    queryKey: ['seo', brandId, 'feeds'],
    queryFn: async () => (await api.get<{ items: Feed[] }>('')).items,
  });
  const change = useMutation({
    mutationFn: (work: () => Promise<unknown>) => work(),
    onSuccess: () => setError(null),
    onError: (e) => setError(problemText(e)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['seo', brandId] }),
  });
  const save = (m: string, l: string, enabled: boolean, stock: boolean) =>
    change.mutate(() => api.put(`${m}/${l}`, { enabled, includeOutOfStock: stock }));
  const place = (f: Feed) =>
    `${markets.find((m) => m.id === f.marketId)?.country.name ?? 'Market'}, ${languageName(f.language)}`;

  return (
    <Section title="Google product feed">
      {error && (
        <Alert tone="danger" className="mb-3">
          {error}
        </Alert>
      )}
      <DataTable
        caption="Product feeds"
        rows={list.data}
        rowKey={(f) => f.id}
        loading={list.isPending}
        error={list.isError ? problemText(list.error) : null}
        empty="No feed set up yet."
        columns={[
          { id: 'place', header: 'Market and language', cell: place },
          {
            id: 'state',
            header: 'Status',
            cell: (f) => <StatusTag value={f.enabled ? 'ACTIVE' : 'INACTIVE'} />,
          },
          {
            id: 'last',
            header: 'Last build',
            cell: (f) =>
              f.lastRun
                ? `${f.lastRun.itemCount} listed, ${f.lastRun.skippedCount} left out`
                : 'Not built yet',
          },
          {
            id: 'actions',
            header: 'Actions',
            hideHeader: true,
            className: 'text-end',
            cell: (f) => (
              <div className="flex justify-end gap-2 py-1">
                <Button onClick={() => setRunsOf(f)}>Reports</Button>
                {canRun && f.enabled && (
                  <Button
                    busy={change.isPending}
                    onClick={() => change.mutate(() => api.post(`${f.id}/run`))}
                  >
                    Build now
                  </Button>
                )}
                {canPublish && (
                  <Button
                    onClick={() => save(f.marketId, f.language, !f.enabled, f.includeOutOfStock)}
                  >
                    {f.enabled ? 'Switch off' : 'Switch on'}
                  </Button>
                )}
              </div>
            ),
          },
        ]}
      />
      {canPublish && (
        <>
          <Fields>
            <MarketSelect markets={markets} value={marketId} onChange={setMarketId} />
            <SelectField
              label="Feed language"
              value={language}
              onChange={(e) => setPicked(e.target.value)}
            >
              {offered.map((l) => (
                <option key={l.languageCode} value={l.languageCode}>
                  {languageName(l.languageCode)}
                </option>
              ))}
            </SelectField>
          </Fields>
          <Checkbox
            label="List products that are out of stock"
            checked={includeOutOfStock}
            onChange={(e) => setIncludeOutOfStock(e.target.checked)}
          />
          <Button
            className="mt-3"
            disabled={!marketId || offered.length === 0}
            busy={change.isPending}
            onClick={() => marketId && save(marketId, language, true, includeOutOfStock)}
          >
            Save feed
          </Button>
        </>
      )}
      {runsOf && <Runs feed={runsOf} title={place(runsOf)} onClose={() => setRunsOf(null)} />}
    </Section>
  );
}

function Runs({ feed, title, onClose }: { feed: Feed; title: string; onClose: () => void }) {
  const { brandId, api } = useBrandApi('feeds');
  const runs = useQuery({
    queryKey: ['seo', brandId, 'feed-runs', feed.id],
    refetchOnMount: 'always',
    queryFn: async () => (await api.get<{ items: Run[] }>(`${feed.id}/runs`)).items,
  });
  return (
    <Drawer open title={`Feed reports: ${title}`} onClose={onClose}>
      {runs.isError && <Alert tone="danger">{problemText(runs.error)}</Alert>}
      {runs.data?.length === 0 && <p className="text-[13px] text-muted">Not built yet.</p>}
      <ul className="space-y-4 text-[13px]">
        {runs.data?.map((r) => (
          <li key={r.id} className="border-b border-line pb-3">
            <p className="flex items-center gap-2">
              <StatusTag value={r.status} />
              {formatDateTime(r.startedAt)}
            </p>
            <p className="mt-1">
              {r.itemCount} listed, {r.skippedCount} left out
            </p>
            <ul className="mt-1 text-xs text-muted">
              {r.problems?.map((p, i) => (
                <li key={i}>
                  {p.name}: missing {p.missing.join(', ')}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </Drawer>
  );
}

function Robots({ brandId }: { brandId: string }) {
  const { api } = useBrandApi('seo');
  const [marketId, setMarketId] = useState<string | null>(null);
  const query = marketId ? `?marketId=${marketId}` : '';
  const saved = useQuery({
    queryKey: ['seo', brandId, 'robots', marketId],
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnMount: 'always',
    queryFn: () => api.get<{ rules: RobotsRule[] }>(`robots${query}`),
  });
  return (
    <Section
      title="Robots rules"
      description="Tells crawlers what not to visit. A wrong rule can hide the whole site from search. With no rules, everything is open."
    >
      <MarketField value={marketId} onChange={setMarketId} />
      {saved.isError && <Alert tone="danger">{problemText(saved.error)}</Alert>}
      {saved.data && (
        <RobotsForm
          key={`${marketId}:${saved.dataUpdatedAt}`}
          rules={saved.data.rules}
          path={`robots${query}`}
        />
      )}
    </Section>
  );
}

const lines = (text: string) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

function RobotsForm({ rules, path }: { rules: RobotsRule[]; path: string }) {
  const { brandId, api } = useBrandApi('seo');
  const queryClient = useQueryClient();
  const canPublish = useCan('seo.publish');
  const [draft, setDraft] = useState(() =>
    rules.map((r) => ({
      userAgent: r.userAgent,
      allow: r.allow.join('\n'),
      disallow: r.disallow.join('\n'),
    })),
  );
  const [message, setMessage] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);
  const save = useMutation({
    mutationFn: () =>
      api.put(path, {
        rules: draft.map((r) => ({
          userAgent: r.userAgent.trim(),
          allow: lines(r.allow),
          disallow: lines(r.disallow),
        })),
      }),
    onSuccess: async () => {
      setMessage({ tone: 'ok', text: 'Robots rules saved.' });
      await queryClient.invalidateQueries({ queryKey: ['seo', brandId, 'robots'] });
    },
    onError: (e) => setMessage({ tone: 'danger', text: problemText(e) }),
  });
  const area = (label: string, value: string, change: (v: string) => void) => (
    <label className="block text-[13px] font-medium">
      {label}
      <textarea
        rows={3}
        disabled={!canPublish}
        value={value}
        onChange={(e) => change(e.target.value)}
        className="mt-1 w-full rounded-md border border-line-strong bg-surface px-3 py-2 font-mono text-xs font-normal disabled:bg-sunken"
      />
    </label>
  );
  return (
    <div className="mt-4">
      {message && (
        <Alert tone={message.tone} className="mb-3">
          {message.text}
        </Alert>
      )}
      {draft.map((rule, i) => {
        const set = (patch: Partial<typeof rule>) =>
          setDraft(draft.map((r, n) => (n === i ? { ...r, ...patch } : r)));
        return (
          <fieldset key={i} className="mb-3 rounded-md border border-line p-3">
            <legend className="px-1 text-xs font-semibold text-muted">Rule {i + 1}</legend>
            <TextField
              label="Crawler"
              help="A crawler name, or * for all."
              disabled={!canPublish}
              value={rule.userAgent}
              onChange={(e) => set({ userAgent: e.target.value })}
            />
            <Fields>
              {area('Allow (one path per line)', rule.allow, (allow) => set({ allow }))}
              {area('Do not visit (one path per line)', rule.disallow, (disallow) =>
                set({ disallow }),
              )}
            </Fields>
            {canPublish && (
              <Button
                variant="danger"
                className="mt-3"
                onClick={() => setDraft(draft.filter((_, n) => n !== i))}
              >
                Remove rule {i + 1}
              </Button>
            )}
          </fieldset>
        );
      })}
      {canPublish && (
        <div className="flex gap-2">
          <Button onClick={() => setDraft([...draft, { userAgent: '*', allow: '', disallow: '' }])}>
            Add rule
          </Button>
          <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
            Save robots rules
          </Button>
        </div>
      )}
    </div>
  );
}
