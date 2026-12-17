'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Gift, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import {
  type Column,
  DataTable,
  EmptyState,
  FilterBar,
  PageHeader,
  SearchBox,
  ViewTabs,
} from '@/components/ui/kit';
import { Button, cx } from '@/components/ui/primitives';
import { errorMessage, useCan } from '@/lib/auth';
import { NeedsBrand, useCatalog } from '@/lib/catalog';
import { type ApiExtrasListRow, whereText, windowText } from './extras-model';
import { SetThumbs } from './extras-parts';

const KEY = (brandId: string | null) => ['catalog', brandId, 'extras'];

/** All extras sets of the brand, with where each shows and a switch to turn it off. */
export function ExtrasScreen() {
  const { brandId, ready, api } = useCatalog();
  const canEdit = useCan('products.edit');
  const router = useRouter();
  const queryClient = useQueryClient();
  const [view, setView] = useState('all');
  const [search, setSearch] = useState('');
  const list = useQuery({
    queryKey: [...KEY(brandId), 'list'],
    enabled: !!brandId,
    queryFn: () => api.get<{ groups: ApiExtrasListRow[] }>('extras'),
  });
  const toggle = useMutation({
    mutationFn: (v: { id: string; active: boolean }) =>
      api.patch(`extras/${v.id}`, { active: v.active }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: KEY(brandId) }),
  });

  const all = useMemo(() => list.data?.groups ?? [], [list.data]);
  const rows = useMemo(() => {
    const q = search.toLowerCase();
    return all.filter(
      (r) =>
        (view === 'all' || (view === 'on' ? r.active : !r.active)) &&
        (!q ||
          r.label.toLowerCase().includes(q) ||
          r.preview.some((p) => p.label.toLowerCase().includes(q))),
    );
  }, [all, view, search]);

  const columns: Array<Column<ApiExtrasListRow>> = [
    {
      id: 'name',
      header: 'Set',
      cell: (r) => (
        <div className="flex items-center gap-3 py-1.5">
          {/* Room for four overlapping tiles, so every set name starts at the same place. */}
          <span className="w-34 shrink-0">
            <SetThumbs preview={r.preview} total={r.itemCount} />
          </span>
          <span className="flex min-w-0 flex-col">
            <Link
              href={`/extras/${r.id}`}
              className="truncate font-medium underline-offset-2 hover:underline"
            >
              {r.label}
            </Link>
            <span className="text-xs text-muted">
              {r.itemCount} {r.itemCount === 1 ? 'choice' : 'choices'}
              {r.photos < r.itemCount && (
                <span className="text-warn"> · {r.itemCount - r.photos} without a photo</span>
              )}
            </span>
          </span>
        </div>
      ),
    },
    {
      id: 'applies',
      header: 'Shows on',
      cell: (r) => <Reach row={r} />,
    },
    {
      id: 'status',
      header: 'On',
      className: 'w-20',
      cell: (r) => (
        <input
          type="checkbox"
          role="switch"
          className="switch"
          aria-label={`${r.label} is ${r.active ? 'on' : 'off'}`}
          checked={r.active}
          disabled={!canEdit || toggle.isPending}
          onChange={(e) => toggle.mutate({ id: r.id, active: e.target.checked })}
        />
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Extras"
        lede="Balloons, cards, chocolates, a gift for Eid: things customers add to what they buy. Make a set once and choose where it shows."
        actions={
          canEdit &&
          brandId && (
            <Button variant="primary" onClick={() => router.push('/extras/new')}>
              <Plus size={15} aria-hidden /> New set
            </Button>
          )
        }
      />
      {!brandId ? (
        <NeedsBrand ready={ready} />
      ) : (
        <DataTable
          caption="Extras sets"
          rows={list.isPending ? undefined : rows}
          rowKey={(r) => r.id}
          loading={list.isPending}
          error={list.isError ? errorMessage(list.error, 'We could not load the extras.') : null}
          onRetry={() => void list.refetch()}
          onRowClick={(r) => router.push(`/extras/${r.id}`)}
          columns={columns}
          toolbar={
            all.length > 0 && (
              <>
                <ViewTabs
                  label="Show"
                  value={view}
                  onChange={setView}
                  views={[
                    { id: 'all', label: 'All', count: all.length },
                    { id: 'on', label: 'On', count: all.filter((r) => r.active).length },
                    { id: 'off', label: 'Off', count: all.filter((r) => !r.active).length },
                  ]}
                />
                <FilterBar>
                  <SearchBox
                    label="Search extras"
                    placeholder="Search sets or choices"
                    onSearch={setSearch}
                  />
                </FilterBar>
              </>
            )
          }
          empty={
            all.length === 0 ? (
              <EmptyState
                icon={<Gift size={20} />}
                title="No extras yet"
                actions={
                  canEdit && (
                    <Button variant="primary" onClick={() => router.push('/extras/new')}>
                      Create the first set
                    </Button>
                  )
                }
              >
                A set is a group of things customers can add, like balloons or cards, each with a
                photo and a price. Show it on every product, or only where it fits.
              </EmptyState>
            ) : (
              'Nothing matches.'
            )
          }
        />
      )}
    </>
  );
}

/** Where a set shows, as a few short chips. */
function Reach({ row }: { row: ApiExtrasListRow }) {
  const places = row.appliesTo;
  if (places.length === 0 && !row.browsable) {
    return <span className="text-warn">Not shown anywhere</span>;
  }
  const shown = places.slice(0, 3);
  return (
    <ul className="flex flex-wrap gap-1.5 py-1">
      {shown.map((a) => {
        const dates = windowText(a.startsAt, a.endsAt);
        return (
          <li
            key={a.id}
            className={cx(
              'rounded-md border px-1.5 py-0.5 text-xs',
              a.effect === 'HIDE' ? 'border-danger/30 text-danger' : 'border-line text-ink-2',
            )}
          >
            {a.effect === 'HIDE' && 'Not on '}
            {a.scope === 'BRAND' ? 'Every product' : whereText(a)}
            {dates && <span className="text-muted"> · {dates}</span>}
          </li>
        );
      })}
      {places.length > shown.length && (
        <li className="px-1 py-0.5 text-xs text-muted">+{places.length - shown.length} more</li>
      )}
      {row.browsable && (
        <li className="rounded-md border border-dashed border-line-strong px-1.5 py-0.5 text-xs text-muted">
          Suggested elsewhere
        </li>
      )}
    </ul>
  );
}
