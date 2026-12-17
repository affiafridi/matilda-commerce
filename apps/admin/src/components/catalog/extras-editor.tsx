'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Search, ShoppingBag, X } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  Drawer,
  PageHeader,
  SaveBar,
  Section,
  SplitLayout,
  StatusTag,
  ViewTabs,
} from '@/components/ui/kit';
import { Alert, Button, FIELD_CONTROL, TextField, cx } from '@/components/ui/primitives';
import { errorMessage, useCan } from '@/lib/auth';
import {
  NeedsBrand,
  type Product,
  type Taxon,
  itemsOf,
  mediaUrl,
  nameIn,
  useCatalog,
} from '@/lib/catalog';
import {
  type ApiExtrasGroup,
  type AssignmentDraft,
  type GroupDraft,
  type Scope,
  emptyGroup,
  reachSentence,
  toBodies,
  toDraft,
} from './extras-model';
import { ChoiceGrid, usePriceSlots } from './extras-parts';

const KEY = (brandId: string | null) => ['catalog', brandId, 'extras'];

/** The page for one extras set: `id` null makes a new one. */
export function ExtrasEditor({ id }: { id: string | null }) {
  const { brandId, ready, api } = useCatalog();
  const loaded = useQuery({
    queryKey: [...KEY(brandId), id],
    enabled: !!brandId && !!id,
    queryFn: () => api.get<ApiExtrasGroup>(`extras/${id}`),
  });
  if (!brandId) return <NeedsBrand ready={ready} />;
  if (id && loaded.isError) return <Alert tone="danger">{errorMessage(loaded.error)}</Alert>;
  if (id && !loaded.data) return <p className="text-[13px] text-muted">Loading…</p>;
  return (
    <Body
      key={loaded.dataUpdatedAt}
      id={id}
      initial={loaded.data ? toDraft(loaded.data) : emptyGroup()}
    />
  );
}

function Body({ id, initial }: { id: string | null; initial: GroupDraft }) {
  const { brandId, api } = useCatalog();
  const router = useRouter();
  const queryClient = useQueryClient();
  const canEdit = useCan('products.edit');
  const canPrice = useCan('pricing.edit');
  const slots = usePriceSlots();
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const justCreated = useSearchParams().get('created') === '1';
  const [saved, setSaved] = useState(justCreated);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const patch = (p: Partial<GroupDraft>) => {
    setSaved(false);
    setDraft((d) => ({ ...d, ...p }));
  };
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);

  const save = useMutation({
    mutationFn: async () => {
      const { group, assignments } = toBodies(draft);
      const result = id
        ? await api.put<ApiExtrasGroup>(`extras/${id}`, group)
        : await api.post<ApiExtrasGroup>('extras', group);
      await api.put(`extras/${result.id}/assignments`, { assignments });
      return result;
    },
    onSuccess: async (result) => {
      setError(null);
      setSaved(true);
      await queryClient.invalidateQueries({ queryKey: KEY(brandId) });
      if (!id) router.replace(`/extras/${result.id}?created=1`);
    },
    onError: (e) => setError(e instanceof Error && !('status' in e) ? e.message : errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: () => api.del(`extras/${id}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: KEY(brandId) });
      router.push('/extras');
    },
    onError: (e) => {
      setConfirmDelete(false);
      setError(errorMessage(e));
    },
  });
  const title = draft.en.trim() || (id ? 'Extras set' : 'New extras set');

  return (
    <>
      {canEdit && (
        <SaveBar
          dirty={dirty || !id}
          busy={save.isPending}
          message={id ? 'Unsaved changes' : 'New extras set'}
          saveLabel={id ? 'Save' : 'Create set'}
          onDiscard={() => (id ? setDraft(initial) : router.push('/extras'))}
          onSave={() => save.mutate()}
        />
      )}
      <PageHeader
        title={title}
        crumbs={[{ label: 'Extras', href: '/extras' }, { label: title }]}
        status={
          id && (
            <StatusTag
              value={draft.active ? 'live' : 'draft'}
              label={draft.active ? 'On' : 'Off'}
            />
          )
        }
      />
      {error && (
        <Alert tone="danger" className="mb-4">
          {error}
        </Alert>
      )}
      {saved && !dirty && (
        <Alert tone="ok" className="mb-4">
          Saved. Customers see the changes within a minute.
        </Alert>
      )}

      <SplitLayout
        main={
          <>
            <Section
              title="Set name"
              description="The heading customers see above these choices, for example “Add balloons”."
            >
              <div className="grid gap-4 sm:grid-cols-2 [&>*]:!mt-0">
                <TextField
                  label="English"
                  placeholder="Add balloons"
                  disabled={!canEdit}
                  value={draft.en}
                  onChange={(e) => patch({ en: e.target.value })}
                />
                <TextField
                  label="Arabic"
                  dir="rtl"
                  disabled={!canEdit}
                  value={draft.ar}
                  onChange={(e) => patch({ ar: e.target.value })}
                />
              </div>
            </Section>

            <Section
              title={`Choices${draft.items.length ? ` (${draft.items.length})` : ''}`}
              description="What customers can add, in the order they see it. Click a choice to change it."
            >
              <ChoiceGrid
                items={draft.items}
                onChange={(items) => patch({ items })}
                slots={slots}
                canEdit={canEdit}
                canPrice={canPrice}
              />
            </Section>
          </>
        }
        side={
          <>
            <Section title="Status">
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  role="switch"
                  className="switch mt-0.5"
                  disabled={!canEdit}
                  checked={draft.active}
                  onChange={(e) => patch({ active: e.target.checked })}
                />
                <span className="text-[13px]">
                  <b className="font-medium">{draft.active ? 'On' : 'Off'}</b>
                  <span className="block text-xs text-muted">
                    {draft.active
                      ? 'Customers can see this set.'
                      : 'Hidden everywhere. Where it shows is kept for later.'}
                  </span>
                </span>
              </label>
            </Section>

            <Where draft={draft} canEdit={canEdit} onChange={patch} />

            <Section title="Customer’s choice">
              <Choice draft={draft} canEdit={canEdit} onChange={patch} />
            </Section>

            {id && canEdit && (
              <div className="px-1">
                <Button
                  variant="quiet"
                  className="text-danger"
                  onClick={() => setConfirmDelete(true)}
                >
                  Delete this set
                </Button>
              </div>
            )}
          </>
        }
      />
      <ConfirmDialog
        open={confirmDelete}
        title={`Delete ${draft.en || 'this set'}?`}
        confirmLabel="Delete set"
        busy={remove.isPending}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => remove.mutate()}
        danger
      >
        It disappears from every product. If customers have already ordered from it, switch it off
        instead.
      </ConfirmDialog>
    </>
  );
}

/* ------------------------------------------------------------------ where */

const blankPlace = (
  scope: Scope,
  effect: 'SHOW' | 'HIDE',
  targetId = '',
  targetName = '',
): AssignmentDraft => ({ scope, targetId, targetName, effect, startsAt: '', endsAt: '' });

const SCOPE_NOUN: Record<Exclude<Scope, 'BRAND'>, string> = {
  CATEGORY: 'Category',
  COLLECTION: 'Collection',
  PRODUCT: 'Product',
};

function Where({
  draft,
  canEdit,
  onChange,
}: {
  draft: GroupDraft;
  canEdit: boolean;
  onChange: (p: Partial<GroupDraft>) => void;
}) {
  const shows = draft.assignments.filter((a) => a.effect === 'SHOW');
  const hides = draft.assignments.filter((a) => a.effect === 'HIDE');
  const everywhere = shows.some((a) => a.scope === 'BRAND');
  const picked = shows.filter((a) => a.scope !== 'BRAND');
  /** The places chosen under "Only some", kept while someone flips to "Every product" and back. */
  const [remembered, setRemembered] = useState<AssignmentDraft[]>(picked);
  const [choosing, setChoosing] = useState<'SHOW' | 'HIDE' | null>(null);
  const season = { from: shows[0]?.startsAt ?? '', until: shows[0]?.endsAt ?? '' };
  const [dated, setDated] = useState(!!(season.from || season.until));

  const withSeason = (rows: AssignmentDraft[]) =>
    rows.map((a) =>
      a.effect === 'SHOW' ? { ...a, startsAt: season.from, endsAt: season.until } : a,
    );
  const setMode = (every: boolean) => {
    if (every === everywhere) return;
    if (every) {
      setRemembered(picked);
      onChange({ assignments: withSeason([blankPlace('BRAND', 'SHOW'), ...hides]) });
    } else {
      onChange({ assignments: withSeason([...remembered, ...hides]) });
    }
  };
  const setPlaces = (effect: 'SHOW' | 'HIDE', rows: AssignmentDraft[]) => {
    const keep = draft.assignments.filter(
      (a) => a.effect !== effect || (effect === 'SHOW' && a.scope === 'BRAND'),
    );
    onChange({ assignments: withSeason([...keep, ...rows]) });
  };
  const drop = (a: AssignmentDraft) =>
    onChange({ assignments: draft.assignments.filter((x) => x !== a) });
  const setDates = (from: string, until: string) =>
    onChange({
      assignments: draft.assignments.map((a) =>
        a.effect === 'SHOW' ? { ...a, startsAt: from, endsAt: until } : a,
      ),
    });

  return (
    <Section title="Where it shows">
      <p
        aria-live="polite"
        className="mb-4 rounded-md bg-sunken px-3 py-2.5 text-[13px] leading-relaxed text-ink-2"
      >
        {reachSentence(draft)}
      </p>

      <fieldset disabled={!canEdit} className="grid gap-2">
        <legend className="sr-only">Show it on</legend>
        <RadioCard
          name="reach"
          checked={everywhere}
          title="Every product"
          text="Good for balloons and cards."
          onSelect={() => setMode(true)}
        />
        <RadioCard
          name="reach"
          checked={!everywhere}
          title="Only some products"
          text="Choose categories, collections or single products."
          onSelect={() => setMode(false)}
        />
      </fieldset>

      {!everywhere && (
        <div className="mt-3">
          <PlaceChips rows={picked} canEdit={canEdit} onDrop={drop} />
          {canEdit && (
            <Button size="sm" className="mt-2" onClick={() => setChoosing('SHOW')}>
              {picked.length ? 'Change places' : 'Choose places'}
            </Button>
          )}
        </div>
      )}

      <div className="mt-5 border-t border-line pt-4">
        <h3 className="text-[13px] font-medium">Leave it off</h3>
        <p className="mt-0.5 text-xs text-muted">Products or categories that should not show it.</p>
        <div className="mt-2">
          <PlaceChips rows={hides} canEdit={canEdit} onDrop={drop} danger />
          {canEdit && (
            <Button size="sm" onClick={() => setChoosing('HIDE')}>
              {hides.length ? 'Change' : 'Leave it off some places'}
            </Button>
          )}
        </div>
      </div>

      <div className="mt-5 border-t border-line pt-4">
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            role="switch"
            className="switch mt-0.5"
            disabled={!canEdit || shows.length === 0}
            checked={dated}
            onChange={(e) => {
              setDated(e.target.checked);
              if (!e.target.checked) setDates('', '');
            }}
          />
          <span className="text-[13px]">
            <b className="font-medium">Only for a season</b>
            <span className="block text-xs text-muted">
              It turns itself on and off. For Eid, Valentine’s or Mother’s Day.
            </span>
          </span>
        </label>
        {dated && shows.length > 0 && (
          <div className="mt-3 grid grid-cols-2 gap-3 [&>*]:!mt-0">
            <TextField
              label="From"
              type="date"
              disabled={!canEdit}
              value={season.from.slice(0, 10)}
              onChange={(e) =>
                setDates(e.target.value ? `${e.target.value}T00:00` : '', season.until)
              }
            />
            <TextField
              label="Until"
              type="date"
              disabled={!canEdit}
              value={season.until.slice(0, 10)}
              onChange={(e) =>
                setDates(season.from, e.target.value ? `${e.target.value}T23:59` : '')
              }
            />
          </div>
        )}
      </div>

      <div className="mt-5 border-t border-line pt-4">
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            className="mt-0.5 size-4 shrink-0 accent-[var(--ink)]"
            disabled={!canEdit}
            checked={draft.browsable}
            onChange={(e) => onChange({ browsable: e.target.checked })}
          />
          <span className="text-[13px]">
            <b className="font-medium">Suggest it on other products too</b>
            <span className="block text-xs text-muted">
              Shown last, under “More extras”. Never required.
            </span>
          </span>
        </label>
      </div>

      <PlacesDialog
        key={choosing ?? 'closed'}
        open={choosing !== null}
        effect={choosing ?? 'SHOW'}
        initial={choosing === 'HIDE' ? hides : picked}
        onClose={() => setChoosing(null)}
        onDone={(rows) => {
          if (choosing) setPlaces(choosing, rows);
          setChoosing(null);
        }}
      />
    </Section>
  );
}

function RadioCard({
  name,
  checked,
  title,
  text,
  onSelect,
}: {
  name: string;
  checked: boolean;
  title: string;
  text: string;
  onSelect: () => void;
}) {
  return (
    <label
      className={cx(
        'flex cursor-pointer items-start gap-3 rounded-md border p-3 transition-colors has-[:disabled]:cursor-default',
        checked ? 'border-ink bg-raised' : 'border-line hover:border-line-strong',
      )}
    >
      <input
        type="radio"
        name={name}
        className="mt-0.5 accent-[var(--ink)]"
        checked={checked}
        onChange={onSelect}
      />
      <span className="text-[13px]">
        <b className="font-medium">{title}</b>
        <span className="block text-xs text-muted">{text}</span>
      </span>
    </label>
  );
}

function PlaceChips({
  rows,
  canEdit,
  onDrop,
  danger,
}: {
  rows: AssignmentDraft[];
  canEdit: boolean;
  onDrop: (a: AssignmentDraft) => void;
  danger?: boolean;
}) {
  if (rows.length === 0) return null;
  return (
    <ul className="mb-2 flex flex-wrap gap-1.5">
      {rows.map((a, i) => {
        const noun = a.scope === 'BRAND' ? '' : SCOPE_NOUN[a.scope];
        return (
          <li
            key={`${a.scope}-${a.targetId}-${i}`}
            className={cx(
              'inline-flex min-h-7 items-center gap-1 rounded-md border py-0.5 ps-2 text-xs',
              canEdit ? 'pe-0.5' : 'pe-2',
              danger ? 'border-danger/30 bg-danger-bg text-danger' : 'border-line bg-surface',
            )}
          >
            <span className={danger ? 'opacity-75' : 'text-muted'}>{noun}</span>
            <span className="font-medium">{a.targetName || 'Unnamed'}</span>
            {canEdit && (
              <button
                type="button"
                onClick={() => onDrop(a)}
                aria-label={`Remove ${a.targetName}`}
                className="grid size-6 place-items-center rounded-sm hover:bg-black/5"
              >
                <X size={12} aria-hidden />
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Tick categories, collections and products in one place. */
function PlacesDialog({
  open,
  effect,
  initial,
  onClose,
  onDone,
}: {
  open: boolean;
  effect: 'SHOW' | 'HIDE';
  initial: AssignmentDraft[];
  onClose: () => void;
  onDone: (rows: AssignmentDraft[]) => void;
}) {
  const { brandId, api } = useCatalog();
  const [tab, setTab] = useState<Exclude<Scope, 'BRAND'>>('CATEGORY');
  const [text, setText] = useState('');
  const [chosen, setChosen] = useState(initial);
  const isOn = (scope: Scope, id: string) =>
    chosen.some((a) => a.scope === scope && a.targetId === id);
  const toggle = (scope: Exclude<Scope, 'BRAND'>, id: string, name: string) =>
    setChosen((rows) =>
      isOn(scope, id)
        ? rows.filter((a) => !(a.scope === scope && a.targetId === id))
        : [...rows, blankPlace(scope, effect, id, name)],
    );

  const taxa = useQuery({
    queryKey: ['catalog', brandId, tab === 'CATEGORY' ? 'categories' : 'collections', 'pick'],
    enabled: open && !!brandId && tab !== 'PRODUCT',
    queryFn: async () =>
      itemsOf(
        await api.get<Taxon[] | { items: Taxon[] }>(
          `${tab === 'CATEGORY' ? 'categories' : 'collections'}?pageSize=200`,
        ),
      ),
  });
  const products = useQuery({
    queryKey: ['catalog', brandId, 'products', 'extras-places', text.trim()],
    enabled: open && !!brandId && tab === 'PRODUCT',
    queryFn: () => {
      const q = new URLSearchParams({ page: '1', pageSize: '50', sort: 'name' });
      if (text.trim()) q.set('search', text.trim());
      return api.get<{ items: Product[] }>(`products?${q}`);
    },
  });
  const needle = text.trim().toLowerCase();
  const rows =
    tab === 'PRODUCT'
      ? (products.data?.items ?? []).map((p) => ({
          id: p.id,
          name: nameIn(p.translations),
          imageId: p.imageId ?? null,
          sub: p.categoryName ?? '',
        }))
      : (taxa.data ?? [])
          .map((t) => ({
            id: t.id,
            name: nameIn(t.translations),
            imageId: null,
            sub: t.productCount !== undefined ? `${t.productCount} products` : '',
          }))
          .filter((t) => !needle || t.name.toLowerCase().includes(needle))
          .sort((a, b) => a.name.localeCompare(b.name));
  const loading = tab === 'PRODUCT' ? products.isPending : taxa.isPending;
  const count = (s: Scope) => chosen.filter((a) => a.scope === s).length;

  return (
    <Drawer
      open={open}
      title={effect === 'SHOW' ? 'Show it on' : 'Leave it off'}
      onClose={onClose}
      footer={
        <>
          <span className="me-auto self-center text-[13px] text-muted">{chosen.length} chosen</span>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => onDone(chosen)}>
            Done
          </Button>
        </>
      }
    >
      <div className="-mx-5 -mt-5 mb-4">
        <ViewTabs
          label="Kind of place"
          value={tab}
          onChange={(v) => {
            setTab(v as Exclude<Scope, 'BRAND'>);
            setText('');
          }}
          views={[
            { id: 'CATEGORY', label: 'Categories', count: count('CATEGORY') || undefined },
            { id: 'COLLECTION', label: 'Collections', count: count('COLLECTION') || undefined },
            { id: 'PRODUCT', label: 'Products', count: count('PRODUCT') || undefined },
          ]}
        />
      </div>
      <div className="relative mb-3">
        <Search
          size={14}
          aria-hidden
          className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-muted"
        />
        <input
          type="search"
          aria-label="Search"
          placeholder={`Search ${tab === 'PRODUCT' ? 'products' : tab === 'CATEGORY' ? 'categories' : 'collections'}`}
          value={text}
          onChange={(e) => setText(e.target.value)}
          className={cx(FIELD_CONTROL, 'ps-8')}
        />
      </div>
      <ul className="divide-y divide-line rounded-md border border-line">
        {loading && <li className="px-3 py-4 text-[13px] text-muted">Loading…</li>}
        {!loading && rows.length === 0 && (
          <li className="px-3 py-4 text-[13px] text-muted">Nothing matches.</li>
        )}
        {rows.map((r) => {
          const on = isOn(tab, r.id);
          return (
            <li key={r.id}>
              <label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-raised">
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={on}
                  onChange={() => toggle(tab, r.id, r.name)}
                />
                <span
                  aria-hidden
                  className={cx(
                    'grid size-[18px] shrink-0 place-items-center rounded-[4px] border',
                    on ? 'border-ink bg-ink text-action-ink' : 'border-line-strong bg-surface',
                  )}
                >
                  {on && <Check size={12} strokeWidth={3} />}
                </span>
                {tab === 'PRODUCT' && (
                  <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-md bg-sunken text-muted">
                    {r.imageId && brandId ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={mediaUrl(brandId, r.imageId, 'thumbnail')}
                        alt=""
                        className="size-full object-cover"
                      />
                    ) : (
                      <ShoppingBag size={14} aria-hidden />
                    )}
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium">{r.name}</span>
                  {r.sub && <span className="block truncate text-xs text-muted">{r.sub}</span>}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </Drawer>
  );
}

/* ------------------------------------------------------------------ choice rules */

const LIMITS = ['', '1', '2', '3', '4', '5', '6', '8', '10'];

function Choice({
  draft,
  canEdit,
  onChange,
}: {
  draft: GroupDraft;
  canEdit: boolean;
  onChange: (p: Partial<GroupDraft>) => void;
}) {
  return (
    <fieldset disabled={!canEdit} className="grid gap-2">
      <legend className="sr-only">Must the customer choose?</legend>
      <RadioCard
        name="required"
        checked={!draft.required}
        title="Optional"
        text="Customers can skip it."
        onSelect={() => onChange({ required: false, minSelect: '0' })}
      />
      <RadioCard
        name="required"
        checked={draft.required}
        title="Required"
        text="Customers must pick before adding to the cart."
        onSelect={() => onChange({ required: true, minSelect: '1' })}
      />
      <label className="mt-2 block text-[13px]">
        <span className="mb-1 block font-medium">How many can they pick?</span>
        <select
          className={FIELD_CONTROL}
          value={LIMITS.includes(draft.maxSelect) ? draft.maxSelect : ''}
          onChange={(e) => onChange({ maxSelect: e.target.value })}
        >
          {LIMITS.map((v) => (
            <option key={v} value={v}>
              {v === '' ? 'As many as they like' : v === '1' ? 'Only one' : `Up to ${v}`}
            </option>
          ))}
        </select>
      </label>
    </fieldset>
  );
}
