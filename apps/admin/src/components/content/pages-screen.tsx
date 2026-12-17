'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CONTENT_KINDS, CONTENT_STATUSES, type ContentKind } from '@matilda/validation';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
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
import { useCan } from '@/lib/auth';
import {
  KIND_LABEL,
  type PageDetail,
  type PageSummary,
  problemText,
  suggestSlug,
  titleOf,
} from '@/lib/content';
import { NeedsBrand, useBrandApi, useBrandPlaces } from '@/lib/ops';
import { MarketField } from './shared';
import { formatDateTime } from '@/lib/forms';

const PAGE_SIZE = 25;
const date = (iso: string) => formatDateTime(iso);

/** Pages, landing pages, the homepage and blog posts of the brand (Phase 7 step 7.11). */
export function PagesScreen() {
  const { brandId, ready, api } = useBrandApi('content');
  const canEdit = useCan('cms.edit');
  const { markets } = useBrandPlaces();
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);

  const list = useQuery({
    queryKey: ['content', brandId, 'pages', q, kind, status, page],
    enabled: !!brandId,
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
      if (q) params.set('q', q);
      if (kind) params.set('kind', kind);
      if (status) params.set('status', status);
      return api.get<{ items: PageSummary[]; total: number }>(`pages?${params}`);
    },
  });
  const filter = (set: (v: string) => void) => (v: string) => {
    set(v);
    setPage(1);
  };
  const marketName = (id: string | null) =>
    id ? (markets.find((m) => m.id === id)?.country.name ?? 'One market') : 'All markets';

  return (
    <>
      <PageHeader
        title="Pages and blog"
        lede="Website pages such as Our story or Contact us, landing pages for campaigns, and blog posts. Visitors see a page only once it is published."
        actions={
          canEdit &&
          brandId && (
            <Button variant="primary" onClick={() => setAdding(true)}>
              Add page
            </Button>
          )
        }
      />
      {!brandId ? (
        <NeedsBrand ready={ready} what="Pages" />
      ) : (
        <>
          <Toolbar>
            <SearchBox label="Search pages" placeholder="Title" onSearch={filter(setQ)} />
            <SelectField
              compact
              label="Kind"
              value={kind}
              onChange={(e) => filter(setKind)(e.target.value)}
            >
              <option value="">All</option>
              {CONTENT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </SelectField>
            <SelectField
              compact
              label="Status"
              value={status}
              onChange={(e) => filter(setStatus)(e.target.value)}
            >
              <option value="">All</option>
              {CONTENT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s.charAt(0) + s.slice(1).toLowerCase()}
                </option>
              ))}
            </SelectField>
          </Toolbar>
          <DataTable
            caption="Pages"
            rows={list.data?.items}
            rowKey={(p) => p.id}
            loading={list.isPending}
            error={list.isError ? problemText(list.error, 'We could not load pages.') : null}
            onRetry={() => void list.refetch()}
            empty="No pages yet."
            columns={[
              {
                id: 'title',
                header: 'Title',
                cell: (p) => (
                  <Link
                    href={`/content/pages/${p.id}`}
                    className="font-medium underline-offset-2 hover:underline"
                  >
                    {titleOf(p.translations)}
                  </Link>
                ),
              },
              { id: 'kind', header: 'Kind', cell: (p) => KIND_LABEL[p.kind] },
              { id: 'market', header: 'Market', cell: (p) => marketName(p.marketId) },
              {
                id: 'status',
                header: 'Status',
                cell: (p) => (
                  <>
                    <StatusTag value={p.status} />
                    {p.status === 'SCHEDULED' && p.publishAt && (
                      <span className="ms-2 text-xs text-muted">{date(p.publishAt)}</span>
                    )}
                  </>
                ),
              },
              { id: 'updated', header: 'Last saved', cell: (p) => date(p.updatedAt) },
            ]}
          />
          <Pager page={page} pageSize={PAGE_SIZE} total={list.data?.total ?? 0} onPage={setPage} />
          {adding && <AddPage onClose={() => setAdding(false)} />}
        </>
      )}
    </>
  );
}

function AddPage({ onClose }: { onClose: () => void }) {
  const { brandId, api } = useBrandApi('content');
  const queryClient = useQueryClient();
  const router = useRouter();
  const [kind, setKind] = useState<ContentKind>('PAGE');
  const [title, setTitle] = useState('');
  const [marketId, setMarketId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: () => {
      if (!title.trim()) throw new Error('Give the page a title in English.');
      return api.post<PageDetail>('pages', {
        kind,
        marketId,
        translations: [
          {
            language: 'en',
            title: title.trim(),
            slug: kind === 'HOMEPAGE' ? null : suggestSlug(title) || null,
          },
        ],
      });
    },
    onSuccess: async (made) => {
      await queryClient.invalidateQueries({ queryKey: ['content', brandId] });
      router.push(`/content/pages/${made.id}`);
    },
    onError: (e) => setError(problemText(e)),
  });

  return (
    <Drawer
      open
      title="Add page"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={create.isPending} onClick={() => create.mutate()}>
            Create draft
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
        label="Kind"
        value={kind}
        onChange={(e) => setKind(e.target.value as ContentKind)}
      >
        {CONTENT_KINDS.map((k) => (
          <option key={k} value={k}>
            {KIND_LABEL[k]}
          </option>
        ))}
      </SelectField>
      <TextField label="Title (English)" value={title} onChange={(e) => setTitle(e.target.value)} />
      <MarketField value={marketId} onChange={setMarketId} />
    </Drawer>
  );
}
