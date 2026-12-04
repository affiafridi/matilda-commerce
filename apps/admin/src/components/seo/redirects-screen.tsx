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
  Section,
  SelectField,
  StatusTag,
  Toolbar,
} from '@/components/ui/kit';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { useCan } from '@/lib/auth';
import { words } from '@/lib/commerce';
import { problemText } from '@/lib/content';
import { NeedsBrand, useBrandApi } from '@/lib/ops';

interface Redirect {
  id: string;
  fromPath: string;
  to: string;
  status: number;
  source: string;
  active: boolean;
  hits: number;
}
interface Missing {
  id: string;
  path: string;
  referrerHost: string | null;
  hits: number;
  lastSeenAt: string;
  resolvedRedirectId: string | null;
}
const PAGE_SIZE = 25;

/** What the drawer starts from: an existing redirect, or a new one for a missing address. */
type Editing = { redirect: Redirect } | { fromPath: string };

export function RedirectsScreen() {
  const { brandId, ready, api } = useBrandApi('redirects');
  const canEdit = useCan('seo.edit');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [missingPage, setMissingPage] = useState(1);
  const [editing, setEditing] = useState<Editing | null>(null);
  const list = useQuery({
    queryKey: ['seo', brandId, 'redirects', q, page],
    enabled: !!brandId,
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
      if (q) params.set('q', q);
      return api.get<{ items: Redirect[]; total: number }>(`?${params}`);
    },
  });
  const missing = useQuery({
    queryKey: ['seo', brandId, 'missing', missingPage],
    enabled: !!brandId,
    queryFn: () =>
      api.get<{ items: Missing[]; total: number }>(
        `not-found?resolved=false&page=${missingPage}&pageSize=${PAGE_SIZE}`,
      ),
  });

  return (
    <>
      <PageHeader
        title="Redirects"
        lede="Old addresses that lead to new ones. Changing a published address adds one by itself."
        actions={
          canEdit &&
          brandId && (
            <Button variant="primary" onClick={() => setEditing({ fromPath: '' })}>
              Add redirect
            </Button>
          )
        }
      />
      {!brandId ? (
        <NeedsBrand ready={ready} what="Redirects" />
      ) : (
        <>
          <Toolbar>
            <SearchBox
              label="Search redirects"
              placeholder="Old or new address"
              onSearch={(v) => {
                setQ(v);
                setPage(1);
              }}
            />
          </Toolbar>
          <DataTable
            caption="Redirects"
            rows={list.data?.items}
            rowKey={(r) => r.id}
            loading={list.isPending}
            error={list.isError ? problemText(list.error) : null}
            onRetry={() => void list.refetch()}
            empty="No redirects yet."
            columns={[
              {
                id: 'from',
                header: 'Old address',
                cell: (r) => (
                  <button
                    type="button"
                    className="break-all text-start font-medium underline-offset-2 hover:underline"
                    onClick={() => setEditing({ redirect: r })}
                  >
                    {r.fromPath}
                  </button>
                ),
              },
              {
                id: 'to',
                header: 'Leads to',
                cell: (r) => <span className="break-all">{r.to}</span>,
              },
              {
                id: 'kind',
                header: 'Kind',
                cell: (r) => (r.status === 301 ? 'Permanent' : 'Temporary'),
              },
              { id: 'source', header: 'Added by', cell: (r) => words(r.source) },
              { id: 'hits', header: 'Used', cell: (r) => r.hits },
              {
                id: 'active',
                header: 'Status',
                cell: (r) => <StatusTag value={r.active ? 'ACTIVE' : 'INACTIVE'} />,
              },
            ]}
          />
          <Pager page={page} pageSize={PAGE_SIZE} total={list.data?.total ?? 0} onPage={setPage} />

          <div className="mt-6">
            <Section
              title="Missing addresses"
              description="Addresses visitors asked for that had nothing to show."
            >
              <DataTable
                caption="Missing addresses"
                rows={missing.data?.items}
                rowKey={(m) => m.id}
                loading={missing.isPending}
                error={missing.isError ? problemText(missing.error) : null}
                empty="Nothing missing has been reported."
                columns={[
                  {
                    id: 'path',
                    header: 'Address',
                    cell: (m) => <span className="break-all">{m.path}</span>,
                  },
                  { id: 'from', header: 'Came from', cell: (m) => m.referrerHost ?? '' },
                  { id: 'hits', header: 'Times', cell: (m) => m.hits },
                  {
                    id: 'last',
                    header: 'Last asked',
                    cell: (m) => new Date(m.lastSeenAt).toLocaleDateString(),
                  },
                  {
                    id: 'fix',
                    header: 'Action',
                    hideHeader: true,
                    className: 'text-end',
                    cell: (m) =>
                      canEdit && (
                        <Button onClick={() => setEditing({ fromPath: m.path })}>Redirect</Button>
                      ),
                  },
                ]}
              />
              <Pager
                page={missingPage}
                pageSize={PAGE_SIZE}
                total={missing.data?.total ?? 0}
                onPage={setMissingPage}
              />
            </Section>
          </div>
        </>
      )}
      {editing && <RedirectDrawer editing={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function RedirectDrawer({ editing, onClose }: { editing: Editing; onClose: () => void }) {
  const { brandId, api } = useBrandApi('redirects');
  const queryClient = useQueryClient();
  const canEdit = useCan('seo.edit');
  const existing = 'redirect' in editing ? editing.redirect : null;
  const [fromPath, setFromPath] = useState(
    'redirect' in editing ? editing.redirect.fromPath : editing.fromPath,
  );
  const [to, setTo] = useState(existing?.to ?? '');
  const [status, setStatus] = useState(existing?.status ?? 301);
  const [active, setActive] = useState(existing?.active ?? true);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () =>
      existing
        ? api.patch(existing.id, { to: to.trim(), status, active })
        : api.post('', { fromPath: fromPath.trim(), to: to.trim(), status }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['seo', brandId] });
      onClose();
    },
    onError: (e) => setError(problemText(e)),
  });
  return (
    <Drawer
      open
      title={existing ? 'Edit redirect' : 'Add redirect'}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{canEdit ? 'Cancel' : 'Close'}</Button>
          {canEdit && (
            <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
              Save redirect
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
      <TextField
        label="Old address"
        placeholder="/old-page"
        disabled={!canEdit || !!existing}
        value={fromPath}
        onChange={(e) => setFromPath(e.target.value)}
      />
      <TextField
        label="Leads to"
        help="A path on this site, or an address starting with https://"
        disabled={!canEdit}
        value={to}
        onChange={(e) => setTo(e.target.value)}
      />
      <SelectField
        label="Kind"
        value={String(status)}
        disabled={!canEdit}
        onChange={(e) => setStatus(Number(e.target.value))}
      >
        <option value="301">Permanent (301)</option>
        <option value="302">Temporary (302)</option>
      </SelectField>
      {existing && (
        <Checkbox
          label="In use"
          checked={active}
          disabled={!canEdit}
          onChange={(e) => setActive(e.target.checked)}
        />
      )}
    </Drawer>
  );
}
