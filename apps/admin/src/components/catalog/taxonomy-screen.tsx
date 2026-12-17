'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Expander, toggled } from '@/components/ui/expander';
import {
  BulkBar,
  type Column,
  DataTable,
  Drawer,
  Fields,
  FilterBar,
  PageHeader,
  SearchBox,
  SelectField,
  StatusTag,
  ViewTabs,
} from '@/components/ui/kit';
import { Alert, Button, FIELD_CONTROL, TextField, cx } from '@/components/ui/primitives';
import { errorMessage, useCan } from '@/lib/auth';
import {
  type CatalogStatus,
  LANGUAGES,
  NeedsBrand,
  type Product,
  type Taxon,
  itemsOf,
  mediaUrl,
  nameIn,
  useCatalog,
} from '@/lib/catalog';

type Kind = 'categories' | 'collections' | 'tags';
const COPY: Record<Kind, { title: string; column: string; one: string; empty: string }> = {
  categories: {
    title: 'Categories',
    column: 'Category',
    one: 'category',
    empty: 'No categories yet. Create the first one.',
  },
  collections: {
    title: 'Collections',
    column: 'Collection',
    one: 'collection',
    empty: 'No collections yet. Create the first one.',
  },
  tags: { title: 'Tags', column: 'Tag', one: 'tag', empty: 'No tags yet. Create the first one.' },
};

interface Draft {
  status: CatalogStatus;
  sortOrder: string;
  parentId: string;
  text: Record<string, { name: string; slug: string; description: string }>;
}

const emptyDraft = (): Draft => ({
  status: 'DRAFT',
  sortOrder: '0',
  parentId: '',
  text: Object.fromEntries(LANGUAGES.map((l) => [l.code, { name: '', slug: '', description: '' }])),
});

const toDraft = (t: Taxon): Draft => {
  const d = emptyDraft();
  d.status = t.status;
  d.sortOrder = String(t.sortOrder);
  d.parentId = t.parentId ?? '';
  for (const tr of t.translations) {
    d.text[tr.language] = {
      name: tr.name,
      slug: tr.slug,
      description: tr.description ?? '',
    };
  }
  return d;
};

const english = (t: Taxon) => t.translations.find((x) => x.language === 'en');
const languageNames = (rows: Array<{ language: string }>) =>
  LANGUAGES.filter((l) => rows.some((r) => r.language === l.code))
    .map((l) => l.name)
    .join(', ');

interface Row {
  item: Taxon;
  depth: number;
  children: number;
  /** One entry per level above: whether a later sibling keeps that level's line going. */
  rails: boolean[];
}

/** Lines that join sub-categories to their parent. Each level is 1.75rem wide. */
function TreeLines({ row, open }: { row: Row; open: boolean }) {
  const at = (level: number) => `calc(${level * 1.75}rem + 0.75rem)`;
  const line = 'pointer-events-none absolute border-line-strong';
  return (
    <span aria-hidden>
      {row.rails.map((more, level) => {
        const own = level === row.depth - 1;
        if (!own && !more) return null;
        return (
          <span
            key={level}
            className={cx(
              line,
              '-top-px border-s',
              own && !more ? 'h-[calc(50%+1px)]' : 'bottom-0',
            )}
            style={{ insetInlineStart: at(level) }}
          />
        );
      })}
      {row.depth > 0 && (
        <span
          className={cx(line, 'top-1/2 border-t')}
          style={{
            insetInlineStart: at(row.depth - 1),
            width: row.children > 0 ? '0.875rem' : '2.25rem',
          }}
        />
      )}
      {open && row.children > 0 && (
        <span
          className={cx(line, 'bottom-0 top-[calc(50%+0.75rem)] border-s')}
          style={{ insetInlineStart: at(row.depth) }}
        />
      )}
    </span>
  );
}

/** Parents first, each followed by its sub-categories while it is open. */
function treeRows(items: Taxon[], open: ReadonlySet<string>): Row[] {
  const ids = new Set(items.map((i) => i.id));
  const byParent = new Map<string | null, Taxon[]>();
  for (const i of items) {
    // A parent missing from the list leaves the item at the top level.
    const parent = i.parentId && ids.has(i.parentId) ? i.parentId : null;
    byParent.set(parent, [...(byParent.get(parent) ?? []), i]);
  }
  const out: Row[] = [];
  const walk = (parent: string | null, above: boolean[]) => {
    const siblings = byParent.get(parent) ?? [];
    siblings.forEach((item, i) => {
      // Top-level categories are not joined to each other.
      const rails = parent === null ? [] : [...above, i < siblings.length - 1];
      const children = byParent.get(item.id)?.length ?? 0;
      out.push({ item, depth: rails.length, children, rails });
      if (open.has(item.id)) walk(item.id, rails);
    });
  };
  walk(null, []);
  return out;
}

export function TaxonomyScreen({ kind }: { kind: Kind }) {
  const copy = COPY[kind];
  const tree = kind === 'categories';
  const { brandId, ready, api } = useCatalog();
  const canManage = useCan('taxonomy.manage');
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<Taxon | 'new' | null>(null);
  const [parentId, setParentId] = useState('');
  const [drawerKey, setDrawerKey] = useState(0);
  const [view, setView] = useState('all');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [problem, setProblem] = useState<string | null>(null);
  /** A new key remounts the drawer so its form starts from the chosen record. */
  const openDrawer = (t: Taxon | 'new', parent = '') => {
    setParentId(parent);
    setEditing(t);
    setDrawerKey((k) => k + 1);
  };
  const list = useQuery({
    queryKey: ['catalog', brandId, kind],
    enabled: !!brandId,
    queryFn: async () =>
      itemsOf(await api.get<Taxon[] | { items: Taxon[] }>(`${kind}?pageSize=200`)),
  });
  const items = list.data ?? [];
  const needle = search.toLowerCase();
  const filtering = view !== 'all' || needle !== '';
  const childrenOf = (id: string) => items.filter((i) => i.parentId === id).length;
  // While searching or on a status view, matches are listed flat so none hides in a closed parent.
  const rows: Row[] =
    tree && !filtering
      ? treeRows(items, open)
      : items
          .filter(
            (i) =>
              (view === 'all' || i.status === view) &&
              (!needle ||
                i.translations.some(
                  (t) => t.name.toLowerCase().includes(needle) || t.slug.includes(needle),
                )),
          )
          .map((item) => ({ item, depth: 0, children: childrenOf(item.id), rails: [] }));

  const bulk = useMutation({
    mutationFn: async (status: CatalogStatus) => {
      let failed = 0;
      for (const id of selected) {
        await api.patch(`${kind}/${id}`, { status }).catch(() => (failed += 1));
      }
      return failed;
    },
    onSuccess: async (failed) => {
      setProblem(failed ? `${failed} of ${selected.size} could not be changed.` : null);
      setSelected(new Set());
      await queryClient.invalidateQueries({ queryKey: ['catalog', brandId, kind] });
    },
  });

  const count = (status: CatalogStatus) => items.filter((i) => i.status === status).length;
  const columns: Array<Column<Row>> = [
    {
      id: 'name',
      header: copy.column,
      cell: (r) => (
        <span
          className="relative flex h-12 items-center gap-2"
          style={{ paddingInlineStart: `${r.depth * 1.75}rem` }}
        >
          {tree && !filtering && <TreeLines row={r} open={open.has(r.item.id)} />}
          {tree &&
            !filtering &&
            (r.children > 0 ? (
              <Expander
                open={open.has(r.item.id)}
                label={`Sub-categories of ${nameIn(r.item.translations)}`}
                onToggle={() => setOpen((o) => toggled(o, r.item.id))}
              />
            ) : (
              <span className="size-6 shrink-0" />
            ))}
          {kind === 'collections' && (
            <Expander
              open={open.has(r.item.id)}
              label={`Products in ${nameIn(r.item.translations)}`}
              onToggle={() => setOpen((o) => toggled(o, r.item.id))}
            />
          )}
          <button
            type="button"
            onClick={() => openDrawer(r.item)}
            className="text-start font-medium underline-offset-2 hover:underline"
          >
            {nameIn(r.item.translations)}
          </button>
        </span>
      ),
    },
    { id: 'status', header: 'Status', cell: (r) => <StatusTag value={r.item.status} /> },
    ...(tree
      ? [
          {
            id: 'children',
            header: 'Sub-categories',
            className: 'text-muted',
            cell: (r: Row) => r.children || '—',
          },
        ]
      : []),
    {
      id: 'slug',
      header: 'Web address',
      className: 'text-muted',
      cell: (r) => english(r.item)?.slug,
    },
    {
      id: 'languages',
      header: 'Languages',
      className: 'text-muted',
      cell: (r) => languageNames(r.item.translations),
    },
    {
      id: 'products',
      header: 'Products',
      className: 'text-end',
      cell: (r) => r.item.productCount ?? 0,
    },
    ...(tree && canManage
      ? [
          {
            id: 'add',
            header: 'Actions',
            hideHeader: true,
            className: 'w-12 text-end',
            cell: (r: Row) => (
              <button
                type="button"
                title="Add sub-category"
                aria-label={`Add a sub-category to ${nameIn(r.item.translations)}`}
                onClick={() => openDrawer('new', r.item.id)}
                className="grid size-7 place-items-center rounded-md text-muted hover:bg-sunken hover:text-ink"
              >
                <Plus size={15} aria-hidden />
              </button>
            ),
          },
        ]
      : []),
  ];

  return (
    <>
      <PageHeader
        title={copy.title}
        actions={
          canManage &&
          brandId && (
            <Button variant="primary" onClick={() => openDrawer('new')}>
              New {copy.one}
            </Button>
          )
        }
      />
      {!brandId ? (
        <NeedsBrand ready={ready} />
      ) : (
        <>
          {problem && (
            <Alert tone="warn" className="mb-3">
              {problem}
            </Alert>
          )}
          <DataTable
            caption={copy.title}
            rows={list.data && rows}
            rowKey={(r) => r.item.id}
            loading={list.isPending}
            error={list.isError ? errorMessage(list.error, `We could not load ${kind}.`) : null}
            onRetry={() => void list.refetch()}
            empty={filtering ? `No ${kind} match.` : copy.empty}
            selection={
              canManage
                ? { selected, onChange: setSelected, label: (r) => nameIn(r.item.translations) }
                : undefined
            }
            expanded={
              kind === 'collections'
                ? (r) => (open.has(r.item.id) ? <CollectionProducts id={r.item.id} /> : null)
                : undefined
            }
            toolbar={
              <>
                <ViewTabs
                  label={`${copy.title} views`}
                  views={[
                    { id: 'all', label: 'All', count: items.length },
                    { id: 'PUBLISHED', label: 'Published', count: count('PUBLISHED') },
                    { id: 'DRAFT', label: 'Drafts', count: count('DRAFT') },
                    { id: 'ARCHIVED', label: 'Archived', count: count('ARCHIVED') },
                  ]}
                  value={view}
                  onChange={(v) => {
                    setView(v);
                    setSelected(new Set());
                  }}
                />
                <FilterBar>
                  <SearchBox
                    label={`Search ${kind}`}
                    placeholder="Name or web address"
                    onSearch={setSearch}
                  />
                  {tree && !filtering && (
                    <>
                      <Button
                        size="sm"
                        variant="quiet"
                        className="ms-auto"
                        onClick={() => setOpen(new Set(items.map((i) => i.id)))}
                      >
                        Expand all
                      </Button>
                      <Button size="sm" variant="quiet" onClick={() => setOpen(new Set())}>
                        Collapse all
                      </Button>
                    </>
                  )}
                </FilterBar>
              </>
            }
            columns={columns}
          />
          <BulkBar count={selected.size} noun={kind} onClear={() => setSelected(new Set())}>
            <Button size="sm" busy={bulk.isPending} onClick={() => bulk.mutate('PUBLISHED')}>
              Publish
            </Button>
            <Button size="sm" onClick={() => bulk.mutate('DRAFT')}>
              Move to draft
            </Button>
            <Button size="sm" onClick={() => bulk.mutate('ARCHIVED')}>
              Archive
            </Button>
          </BulkBar>
          <TaxonDrawer
            key={drawerKey}
            kind={kind}
            target={editing}
            parentId={parentId}
            all={items}
            canManage={canManage}
            onClose={() => setEditing(null)}
          />
        </>
      )}
    </>
  );
}

/** The first few products of an opened collection. */
function CollectionProducts({ id }: { id: string }) {
  const { brandId, api } = useCatalog();
  const products = useQuery({
    queryKey: ['catalog', brandId, 'products', 'collection', id],
    queryFn: () =>
      api.get<{ items: Product[]; total: number }>(`products?collectionId=${id}&pageSize=8`),
  });
  if (products.isError) return <p className="text-danger">We could not load the products.</p>;
  if (!products.data) return <p className="text-muted">Loading…</p>;
  if (products.data.total === 0)
    return <p className="text-muted">No products in this collection.</p>;
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-2">
      {products.data.items.map((p) => (
        <li key={p.id} className="flex items-center gap-2">
          {p.imageId && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={mediaUrl(brandId!, p.imageId, 'thumbnail')}
              alt=""
              className="size-9 rounded-md border border-line object-cover"
            />
          )}
          <Link href={`/products/${p.id}`} className="hover:underline">
            {nameIn(p.translations) || 'Untitled'}
          </Link>
        </li>
      ))}
      {products.data.total > products.data.items.length && (
        <li className="text-muted">and {products.data.total - products.data.items.length} more</li>
      )}
    </ul>
  );
}

function TaxonDrawer({
  kind,
  target,
  all,
  parentId,
  canManage,
  onClose,
}: {
  /** Preset when adding a sub-category. */
  parentId: string;
  kind: Kind;
  target: Taxon | 'new' | null;
  all: Taxon[];
  canManage: boolean;
  onClose: () => void;
}) {
  const copy = COPY[kind];
  const { brandId, api } = useCatalog();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<Draft>(() =>
    target && target !== 'new' ? toDraft(target) : { ...emptyDraft(), parentId },
  );
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const creating = target === 'new';
  const taxon = target && target !== 'new' ? target : null;

  const setText = (lang: string, field: 'name' | 'slug' | 'description', value: string) =>
    setDraft((d) => ({ ...d, text: { ...d.text, [lang]: { ...d.text[lang]!, [field]: value } } }));

  const finish = async () => {
    await queryClient.invalidateQueries({ queryKey: ['catalog', brandId, kind] });
    setError(null);
    onClose();
  };

  const save = useMutation({
    mutationFn: async () => {
      const sortOrder = Number(draft.sortOrder);
      if (!Number.isInteger(sortOrder) || sortOrder < 0)
        throw new Error('Sort order must be a whole number from 0.');
      const filled = LANGUAGES.filter((l) => draft.text[l.code]!.name.trim() !== '');
      if (!draft.text.en!.name.trim()) throw new Error('Enter the English name.');
      const body = (code: string) => {
        const t = draft.text[code]!;
        return {
          name: t.name.trim(),
          ...(t.slug.trim() && { slug: t.slug.trim() }),
          description: t.description.trim() || null,
        };
      };
      const base = {
        status: draft.status,
        sortOrder,
        ...(kind === 'categories' && { parentId: draft.parentId || null }),
      };
      if (creating) {
        await api.post(kind, {
          ...base,
          translations: filled.map((l) => ({ language: l.code, ...body(l.code) })),
        });
        return;
      }
      const id = taxon!.id;
      await api.patch(`${kind}/${id}`, base);
      for (const l of LANGUAGES) {
        const has = taxon!.translations.some((t) => t.language === l.code);
        const wants = draft.text[l.code]!.name.trim() !== '';
        if (wants) await api.put(`${kind}/${id}/translations/${l.code}`, body(l.code));
        else if (has && !l.required) await api.del(`${kind}/${id}/translations/${l.code}`);
      }
    },
    onSuccess: finish,
    onError: (e) => setError(e instanceof Error && !('status' in e) ? e.message : errorMessage(e)),
  });

  const remove = useMutation({
    mutationFn: () => api.del(`${kind}/${taxon!.id}`),
    onSuccess: async () => {
      setConfirmDelete(false);
      await finish();
    },
    onError: (e) => {
      setConfirmDelete(false);
      setError(errorMessage(e));
    },
  });

  const parents = all.filter((c) => c.id !== taxon?.id);

  return (
    <>
      <Drawer
        wide
        open={target !== null}
        title={creating ? `New ${copy.one}` : `Edit ${copy.one}`}
        onClose={onClose}
        footer={
          <>
            {canManage && taxon && (
              <Button variant="danger" className="me-auto" onClick={() => setConfirmDelete(true)}>
                Delete
              </Button>
            )}
            <Button onClick={onClose}>{canManage ? 'Cancel' : 'Close'}</Button>
            {canManage && (
              <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
                {creating ? `Create ${copy.one}` : 'Save changes'}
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
        <Fields columns={kind === 'categories' ? 3 : 2}>
          <SelectField
            label="Status"
            disabled={!canManage}
            value={draft.status}
            onChange={(e) => setDraft({ ...draft, status: e.target.value as CatalogStatus })}
          >
            <option value="DRAFT">Draft</option>
            <option value="PUBLISHED">Published</option>
            <option value="ARCHIVED">Archived</option>
          </SelectField>
          {kind === 'categories' && (
            <SelectField
              label="Parent category"
              disabled={!canManage}
              value={draft.parentId}
              onChange={(e) => setDraft({ ...draft, parentId: e.target.value })}
            >
              <option value="">None (top level)</option>
              {parents.map((p) => (
                <option key={p.id} value={p.id}>
                  {nameIn(p.translations)}
                </option>
              ))}
            </SelectField>
          )}
          <TextField
            label="Position"
            inputMode="numeric"
            help="Lower numbers come first in menus and lists."
            disabled={!canManage}
            value={draft.sortOrder}
            onChange={(e) => setDraft({ ...draft, sortOrder: e.target.value })}
          />
        </Fields>
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {LANGUAGES.map((l) => {
            const t = draft.text[l.code]!;
            const rtl = l.code === 'ar';
            const missing = !t.name.trim();
            return (
              <fieldset
                key={l.code}
                className="rounded-lg border border-line p-4 [&>div]:!mt-0 [&>div+div]:!mt-4"
              >
                <legend className="flex items-center gap-2 px-1 text-[13px] font-semibold">
                  {l.name}
                  {missing && (
                    <span className="rounded-sm bg-warn-bg px-1.5 py-px text-[11px] font-medium text-warn">
                      {l.required ? 'Needed' : 'Not translated'}
                    </span>
                  )}
                </legend>
                <TextField
                  label="Name"
                  lang={l.code}
                  disabled={!canManage}
                  dir={rtl ? 'rtl' : undefined}
                  value={t.name}
                  onChange={(e) => setText(l.code, 'name', e.target.value)}
                />
                <TextField
                  label="Web address"
                  disabled={!canManage}
                  placeholder="Made from the name"
                  help={
                    t.slug.trim()
                      ? `Shop address: /${rtl ? 'ar/' : ''}${t.slug.trim()}`
                      : 'Leave empty to make it from the name.'
                  }
                  value={t.slug}
                  onChange={(e) => setText(l.code, 'slug', e.target.value)}
                />
                <div>
                  <label
                    htmlFor={`taxon-description-${l.code}`}
                    className="mb-1 block text-[13px] font-medium text-ink"
                  >
                    Description
                  </label>
                  <textarea
                    id={`taxon-description-${l.code}`}
                    lang={l.code}
                    rows={4}
                    dir={rtl ? 'rtl' : undefined}
                    disabled={!canManage}
                    // An English hint inside a right-to-left box reads backwards.
                    placeholder={rtl ? undefined : 'Shown at the top of its page in the shop.'}
                    value={t.description}
                    onChange={(e) => setText(l.code, 'description', e.target.value)}
                    className={cx(FIELD_CONTROL, 'h-auto border-line-strong py-2 leading-relaxed')}
                  />
                </div>
              </fieldset>
            );
          })}
        </div>
      </Drawer>
      <ConfirmDialog
        open={confirmDelete}
        title={`Delete this ${copy.one}?`}
        confirmLabel={`Delete ${copy.one}`}
        danger
        busy={remove.isPending}
        onConfirm={() => remove.mutate()}
        onCancel={() => setConfirmDelete(false)}
      >
        It disappears from the catalog. The address is kept so old links can be redirected later.
        Items that are still in use cannot be deleted.
      </ConfirmDialog>
    </>
  );
}
