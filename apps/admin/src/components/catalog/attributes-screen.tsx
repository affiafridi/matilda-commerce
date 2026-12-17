'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Expander, toggled } from '@/components/ui/expander';
import { FilterMenu } from '@/components/ui/filters';
import {
  BulkBar,
  DataTable,
  Drawer,
  FilterBar,
  PageHeader,
  SearchBox,
  SelectField,
} from '@/components/ui/kit';
import { Alert, Button, FIELD_CONTROL, TextField, cx } from '@/components/ui/primitives';
import { errorMessage, useCan } from '@/lib/auth';
import { type Attribute, LANGUAGES, NeedsBrand, itemsOf, labelIn, useCatalog } from '@/lib/catalog';

interface ValueRow {
  id?: string;
  key: string;
  en: string;
  ar: string;
  colorHex: string;
}
interface Draft {
  key: string;
  kind: Attribute['kind'];
  en: string;
  ar: string;
  values: ValueRow[];
}

const emptyDraft = (): Draft => ({ key: '', kind: 'TEXT', en: '', ar: '', values: [] });
const labelOf = (rows: Array<{ language: string; label: string }>, lang: string) =>
  rows.find((r) => r.language === lang)?.label ?? '';

const toDraft = (a: Attribute): Draft => ({
  key: a.key,
  kind: a.kind,
  en: labelOf(a.translations, 'en'),
  ar: labelOf(a.translations, 'ar'),
  values: a.values.map((v) => ({
    id: v.id,
    key: v.key,
    en: labelOf(v.translations, 'en'),
    ar: labelOf(v.translations, 'ar'),
    colorHex: v.colorHex ?? '',
  })),
});

const translations = (en: string, ar: string) => [
  { language: 'en', label: en.trim() },
  ...(ar.trim() ? [{ language: 'ar', label: ar.trim() }] : []),
];

const KINDS = [
  { id: 'TEXT', label: 'Text' },
  { id: 'COLOR', label: 'Colour' },
  { id: 'NUMBER', label: 'Number' },
];
const kindLabel = (kind: Attribute['kind']) => KINDS.find((k) => k.id === kind)?.label;

export function AttributesScreen() {
  const { brandId, ready, api } = useCatalog();
  const canManage = useCan('taxonomy.manage');
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<Attribute | 'new' | null>(null);
  const [drawerKey, setDrawerKey] = useState(0);
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const openDrawer = (t: Attribute | 'new') => {
    setEditing(t);
    setDrawerKey((k) => k + 1);
  };
  const list = useQuery({
    queryKey: ['catalog', brandId, 'attributes'],
    enabled: !!brandId,
    queryFn: async () =>
      itemsOf(await api.get<Attribute[] | { items: Attribute[] }>('attributes?pageSize=200')),
  });
  const needle = search.toLowerCase();
  const rows = list.data?.filter(
    (a) =>
      (!kind || a.kind === kind) &&
      (!needle ||
        a.key.includes(needle) ||
        a.translations.some((t) => t.label.toLowerCase().includes(needle))),
  );

  const removeSelected = useMutation({
    mutationFn: async () => {
      let failed = 0;
      for (const id of selected) {
        await api.del(`attributes/${id}`).catch(() => (failed += 1));
      }
      return failed;
    },
    onSuccess: async (failed) => {
      setProblem(
        failed ? `${failed} of ${selected.size} are used by products and were kept.` : null,
      );
      setSelected(new Set());
      setConfirmDelete(false);
      await queryClient.invalidateQueries({ queryKey: ['catalog', brandId, 'attributes'] });
    },
  });

  return (
    <>
      <PageHeader
        title="Attributes"
        actions={
          canManage &&
          brandId && (
            <Button variant="primary" onClick={() => openDrawer('new')}>
              New attribute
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
            caption="Attributes"
            rows={rows}
            rowKey={(a) => a.id}
            loading={list.isPending}
            error={list.isError ? errorMessage(list.error, 'We could not load attributes.') : null}
            onRetry={() => void list.refetch()}
            empty={search || kind ? 'No attributes match.' : 'No attributes yet.'}
            selection={
              canManage
                ? { selected, onChange: setSelected, label: (a) => labelIn(a.translations) }
                : undefined
            }
            expanded={(a) =>
              open.has(a.id) ? <Values attribute={a} canManage={canManage} /> : null
            }
            toolbar={
              <FilterBar>
                <SearchBox label="Search attributes" placeholder="Name" onSearch={setSearch} />
                <FilterMenu label="Type" value={kind} options={KINDS} onChange={setKind} />
              </FilterBar>
            }
            columns={[
              {
                id: 'label',
                header: 'Attribute',
                cell: (a) => (
                  <span className="flex items-center gap-2">
                    <Expander
                      open={open.has(a.id)}
                      label={`Values of ${labelIn(a.translations)}`}
                      onToggle={() => setOpen((o) => toggled(o, a.id))}
                    />
                    <button
                      type="button"
                      onClick={() => openDrawer(a)}
                      className="text-start font-medium underline-offset-2 hover:underline"
                    >
                      {labelIn(a.translations)}
                    </button>
                  </span>
                ),
              },
              {
                id: 'kind',
                header: 'Type',
                className: 'text-muted',
                cell: (a) => kindLabel(a.kind),
              },
              {
                id: 'values',
                header: 'Values',
                className: 'text-muted',
                cell: (a) =>
                  a.values.length === 0 ? (
                    '—'
                  ) : a.kind === 'COLOR' ? (
                    <span className="flex">
                      <span className="sr-only">
                        {a.values.map((v) => labelIn(v.translations)).join(', ')}
                      </span>
                      {a.values.slice(0, 12).map((v) => (
                        <Swatch key={v.id} hex={v.colorHex} title={labelIn(v.translations)} />
                      ))}
                    </span>
                  ) : (
                    <span className="block max-w-[20rem] truncate">
                      {a.values.map((v) => labelIn(v.translations)).join(', ')}
                    </span>
                  ),
              },
              {
                id: 'count',
                header: 'Number of values',
                className: 'text-end',
                cell: (a) => a.values.length,
              },
              {
                id: 'languages',
                header: 'Languages',
                className: 'text-muted',
                cell: (a) =>
                  LANGUAGES.filter((l) => a.translations.some((t) => t.language === l.code))
                    .map((l) => l.name)
                    .join(', '),
              },
              {
                id: 'products',
                header: 'Products',
                className: 'text-end',
                cell: (a) => a.productCount ?? 0,
              },
            ]}
          />
          <BulkBar count={selected.size} noun="attributes" onClear={() => setSelected(new Set())}>
            <Button size="sm" onClick={() => setConfirmDelete(true)}>
              Delete unused
            </Button>
          </BulkBar>
          <ConfirmDialog
            open={confirmDelete}
            title={`Delete ${selected.size} selected?`}
            confirmLabel="Delete"
            danger
            busy={removeSelected.isPending}
            onConfirm={() => removeSelected.mutate()}
            onCancel={() => setConfirmDelete(false)}
          >
            Attributes that products still use are kept.
          </ConfirmDialog>
          <AttributeDrawer
            key={drawerKey}
            target={editing}
            canManage={canManage}
            onClose={() => setEditing(null)}
          />
        </>
      )}
    </>
  );
}

function Swatch({ hex, title }: { hex: string | null; title?: string }) {
  return (
    <span
      aria-hidden
      title={title}
      className="-me-1 inline-block size-3.5 rounded-full border border-line-strong"
      style={{ background: hex ?? 'var(--sunken)' }}
    />
  );
}

/** The values of an opened attribute: each one editable where it stands, and a row to add one. */
function Values({ attribute, canManage }: { attribute: Attribute; canManage: boolean }) {
  const { brandId, api } = useCatalog();
  const queryClient = useQueryClient();
  const [label, setLabel] = useState('');
  const [arabic, setArabic] = useState('');
  const [hex, setHex] = useState('#c8a2c8');
  const [error, setError] = useState<string | null>(null);
  const isColor = attribute.kind === 'COLOR';
  const name = labelIn(attribute.translations);
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ['catalog', brandId, 'attributes'] });
  const fail = (e: unknown) =>
    setError(e instanceof Error && !('status' in e) ? e.message : errorMessage(e));

  const add = useMutation({
    mutationFn: () => {
      const key = label
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      if (!key) throw new Error('Enter the value in English.');
      return api.post(`attributes/${attribute.id}/values`, {
        key,
        colorHex: isColor ? hex : null,
        sortOrder: attribute.values.length,
        translations: translations(label, arabic),
      });
    },
    onSuccess: async () => {
      setLabel('');
      setArabic('');
      setError(null);
      await refresh();
    },
    onError: fail,
  });

  const cols = isColor
    ? 'grid-cols-[2.75rem_minmax(0,1fr)_minmax(0,1fr)_5rem_7.5rem]'
    : 'grid-cols-[minmax(0,1fr)_minmax(0,1fr)_5rem_7.5rem]';

  return (
    <div className="overflow-hidden rounded-md border border-line bg-surface">
      <div
        role="row"
        className={cx(
          'grid items-center gap-3 border-b border-line px-3 py-2 text-xs text-muted',
          cols,
        )}
      >
        {isColor && <span>Colour</span>}
        <span>English</span>
        <span>Arabic</span>
        <span className="text-end">Products</span>
        <span className="sr-only">Actions</span>
      </div>
      <ul aria-label={`${name} values`}>
        {attribute.values.map((v) => (
          <ValueRowEditor
            key={v.id}
            attributeId={attribute.id}
            value={v}
            isColor={isColor}
            cols={cols}
            canManage={canManage}
            onSaved={refresh}
            onError={fail}
          />
        ))}
      </ul>
      {attribute.values.length === 0 && (
        <p className="px-3 py-3 text-[13px] text-muted">No values yet.</p>
      )}
      {canManage && (
        <form
          noValidate
          className={cx('grid items-center gap-3 border-t border-line bg-raised px-3 py-2.5', cols)}
          onSubmit={(e) => {
            e.preventDefault();
            add.mutate();
          }}
        >
          {isColor && (
            <input
              type="color"
              aria-label="Colour of the new value"
              value={hex}
              onChange={(e) => setHex(e.target.value)}
              className="h-[34px] w-11 rounded-md border border-line-strong bg-surface p-1"
            />
          )}
          <input
            aria-label={`New ${name} value in English`}
            placeholder="New value"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            className={cx(FIELD_CONTROL, 'border-line-strong')}
          />
          <input
            aria-label={`New ${name} value in Arabic`}
            placeholder="بالعربية"
            dir="rtl"
            lang="ar"
            value={arabic}
            onChange={(e) => setArabic(e.target.value)}
            className={cx(FIELD_CONTROL, 'border-line-strong')}
          />
          <span />
          <Button type="submit" busy={add.isPending} className="justify-self-end">
            Add value
          </Button>
        </form>
      )}
      {error && (
        <p role="alert" className="border-t border-line px-3 py-2 text-[13px] text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

/** One value: its colour, English and Arabic names; Save shows once something changed. */
function ValueRowEditor({
  attributeId,
  value,
  isColor,
  cols,
  canManage,
  onSaved,
  onError,
}: {
  attributeId: string;
  value: Attribute['values'][number];
  isColor: boolean;
  cols: string;
  canManage: boolean;
  onSaved: () => Promise<unknown>;
  onError: (e: unknown) => void;
}) {
  const { api } = useCatalog();
  const start = {
    en: labelOf(value.translations, 'en'),
    ar: labelOf(value.translations, 'ar'),
    hex: value.colorHex ?? '#dddddd',
  };
  const [d, setD] = useState(start);
  const [confirm, setConfirm] = useState(false);
  const changed = d.en !== start.en || d.ar !== start.ar || (isColor && d.hex !== start.hex);
  const base = `attributes/${attributeId}/values/${value.id}`;
  const used = (value.productCount ?? 0) > 0;
  const label = start.en || value.key;

  const save = useMutation({
    mutationFn: async () => {
      if (!d.en.trim()) throw new Error('Every value needs an English name.');
      if (isColor && d.hex !== start.hex) {
        await api.patch(base, { key: value.key, colorHex: d.hex, sortOrder: value.sortOrder });
      }
      if (d.en.trim() !== start.en)
        await api.put(`${base}/translations/en`, { label: d.en.trim() });
      if (d.ar.trim() !== start.ar) {
        if (d.ar.trim()) await api.put(`${base}/translations/ar`, { label: d.ar.trim() });
        else await api.del(`${base}/translations/ar`);
      }
    },
    onSuccess: onSaved,
    onError,
  });
  const remove = useMutation({
    mutationFn: () => api.del(base),
    onSuccess: async () => {
      setConfirm(false);
      await onSaved();
    },
    onError: (e) => {
      setConfirm(false);
      onError(e);
    },
  });

  return (
    <li
      className={cx('grid items-center gap-3 border-b border-line px-3 py-2 last:border-b-0', cols)}
    >
      {isColor && (
        <input
          type="color"
          aria-label={`Colour of ${label}`}
          disabled={!canManage}
          value={d.hex}
          onChange={(e) => setD({ ...d, hex: e.target.value })}
          className="h-[34px] w-11 rounded-md border border-line-strong bg-surface p-1 disabled:opacity-60"
        />
      )}
      <input
        aria-label={`${label} in English`}
        disabled={!canManage}
        value={d.en}
        onChange={(e) => setD({ ...d, en: e.target.value })}
        className={cx(FIELD_CONTROL, 'border-transparent hover:border-line-strong')}
      />
      <input
        aria-label={`${label} in Arabic`}
        dir="rtl"
        lang="ar"
        disabled={!canManage}
        placeholder="Not translated"
        value={d.ar}
        onChange={(e) => setD({ ...d, ar: e.target.value })}
        className={cx(
          FIELD_CONTROL,
          'border-transparent hover:border-line-strong',
          !d.ar && 'placeholder:text-warn',
        )}
      />
      <span className="tabular text-end text-[13px] text-ink-2">{value.productCount ?? 0}</span>
      <span className="flex justify-end gap-1">
        {canManage && changed && (
          <>
            <Button size="sm" variant="quiet" onClick={() => setD(start)}>
              Undo
            </Button>
            <Button size="sm" variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
              Save
            </Button>
          </>
        )}
        {canManage && !changed && (
          <button
            type="button"
            aria-label={used ? `${label} is used by products` : `Delete ${label}`}
            title={used ? 'Used by products, so it cannot be deleted' : `Delete ${label}`}
            disabled={used}
            onClick={() => setConfirm(true)}
            className="grid size-7 place-items-center rounded-md text-muted hover:bg-danger-bg hover:text-danger disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-muted"
          >
            <Trash2 size={14} aria-hidden />
          </button>
        )}
      </span>
      <ConfirmDialog
        open={confirm}
        title={`Delete ${label}?`}
        confirmLabel="Delete value"
        danger
        busy={remove.isPending}
        onConfirm={() => remove.mutate()}
        onCancel={() => setConfirm(false)}
      >
        No product uses it. It disappears from the shop’s filters.
      </ConfirmDialog>
    </li>
  );
}

function AttributeDrawer({
  target,
  canManage,
  onClose,
}: {
  target: Attribute | 'new' | null;
  canManage: boolean;
  onClose: () => void;
}) {
  const { brandId, api } = useCatalog();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<Draft>(() =>
    target && target !== 'new' ? toDraft(target) : emptyDraft(),
  );
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const creating = target === 'new';
  const attribute = target && target !== 'new' ? target : null;

  const setValue = (i: number, patch: Partial<ValueRow>) =>
    setDraft((d) => ({ ...d, values: d.values.map((v, n) => (n === i ? { ...v, ...patch } : v)) }));

  const finish = async () => {
    await queryClient.invalidateQueries({ queryKey: ['catalog', brandId, 'attributes'] });
    onClose();
  };

  const save = useMutation({
    mutationFn: async () => {
      if (!draft.key.trim()) throw new Error('Enter a key such as size.');
      if (!draft.en.trim()) throw new Error('Enter the English label.');
      const isColor = draft.kind === 'COLOR';
      for (const v of draft.values) {
        if (!v.key.trim() || !v.en.trim())
          throw new Error('Every value needs a key and an English label.');
        if (isColor && v.colorHex && !/^#[0-9A-Fa-f]{6}$/.test(v.colorHex)) {
          throw new Error('Colours look like #C8A2C8.');
        }
      }
      const valueBody = (v: ValueRow, sortOrder: number) => ({
        key: v.key.trim(),
        colorHex: isColor && v.colorHex ? v.colorHex : null,
        sortOrder,
      });
      if (creating) {
        await api.post('attributes', {
          key: draft.key.trim(),
          kind: draft.kind,
          translations: translations(draft.en, draft.ar),
          values: draft.values.map((v, i) => ({
            ...valueBody(v, i),
            translations: translations(v.en, v.ar),
          })),
        });
        return;
      }
      const id = attribute!.id;
      await api.patch(`attributes/${id}`, { key: draft.key.trim(), kind: draft.kind });
      await api.put(`attributes/${id}/translations/en`, { label: draft.en.trim() });
      if (draft.ar.trim())
        await api.put(`attributes/${id}/translations/ar`, { label: draft.ar.trim() });
      else if (labelOf(attribute!.translations, 'ar'))
        await api.del(`attributes/${id}/translations/ar`);
      const keep = new Set(draft.values.flatMap((v) => (v.id ? [v.id] : [])));
      for (const old of attribute!.values) {
        if (!keep.has(old.id)) await api.del(`attributes/${id}/values/${old.id}`);
      }
      for (const [i, v] of draft.values.entries()) {
        if (!v.id) {
          await api.post(`attributes/${id}/values`, {
            ...valueBody(v, i),
            translations: translations(v.en, v.ar),
          });
          continue;
        }
        await api.patch(`attributes/${id}/values/${v.id}`, valueBody(v, i));
        await api.put(`attributes/${id}/values/${v.id}/translations/en`, { label: v.en.trim() });
        if (v.ar.trim())
          await api.put(`attributes/${id}/values/${v.id}/translations/ar`, { label: v.ar.trim() });
        else
          await api.del(`attributes/${id}/values/${v.id}/translations/ar`).catch(() => undefined);
      }
    },
    onSuccess: finish,
    onError: (e) => setError(e instanceof Error && !('status' in e) ? e.message : errorMessage(e)),
  });

  const remove = useMutation({
    mutationFn: () => api.del(`attributes/${attribute!.id}`),
    onSuccess: async () => {
      setConfirmDelete(false);
      await finish();
    },
    onError: (e) => {
      setConfirmDelete(false);
      setError(errorMessage(e));
    },
  });

  return (
    <>
      <Drawer
        open={target !== null}
        title={creating ? 'New attribute' : 'Edit attribute'}
        onClose={onClose}
        footer={
          <>
            {canManage && attribute && (
              <Button variant="danger" className="me-auto" onClick={() => setConfirmDelete(true)}>
                Delete
              </Button>
            )}
            <Button onClick={onClose}>{canManage ? 'Cancel' : 'Close'}</Button>
            {canManage && (
              <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
                {creating ? 'Create attribute' : 'Save changes'}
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
          label="Key"
          disabled={!canManage}
          placeholder="size"
          value={draft.key}
          onChange={(e) => setDraft({ ...draft, key: e.target.value })}
        />
        <SelectField
          label="Type"
          disabled={!canManage}
          value={draft.kind}
          onChange={(e) => setDraft({ ...draft, kind: e.target.value as Attribute['kind'] })}
        >
          <option value="TEXT">Text</option>
          <option value="COLOR">Colour</option>
          <option value="NUMBER">Number</option>
        </SelectField>
        <TextField
          label="Label (English)"
          disabled={!canManage}
          value={draft.en}
          onChange={(e) => setDraft({ ...draft, en: e.target.value })}
        />
        <TextField
          label="Label (Arabic, optional)"
          dir="rtl"
          disabled={!canManage}
          value={draft.ar}
          onChange={(e) => setDraft({ ...draft, ar: e.target.value })}
        />
        <fieldset className="mt-6 border-t border-line pt-4">
          <legend className="px-1 text-[13px] font-semibold">Values</legend>
          {draft.values.length === 0 && <p className="text-xs text-muted">No values yet.</p>}
          {draft.values.map((v, i) => (
            <div key={v.id ?? `new-${i}`} className="mt-3 rounded-md border border-line p-3">
              <div className="grid grid-cols-2 gap-x-3">
                <TextField
                  label={`Value ${i + 1} key`}
                  disabled={!canManage}
                  value={v.key}
                  onChange={(e) => setValue(i, { key: e.target.value })}
                />
                {draft.kind === 'COLOR' ? (
                  <TextField
                    label={`Value ${i + 1} colour`}
                    disabled={!canManage}
                    placeholder="#C8A2C8"
                    value={v.colorHex}
                    onChange={(e) => setValue(i, { colorHex: e.target.value })}
                  />
                ) : (
                  <div />
                )}
              </div>
              <div className="grid grid-cols-2 gap-x-3">
                <TextField
                  label={`Value ${i + 1} English`}
                  disabled={!canManage}
                  value={v.en}
                  onChange={(e) => setValue(i, { en: e.target.value })}
                />
                <TextField
                  label={`Value ${i + 1} Arabic`}
                  dir="rtl"
                  disabled={!canManage}
                  value={v.ar}
                  onChange={(e) => setValue(i, { ar: e.target.value })}
                />
              </div>
              {canManage && (
                <Button
                  className="mt-3"
                  onClick={() =>
                    setDraft((d) => ({ ...d, values: d.values.filter((_, n) => n !== i) }))
                  }
                >
                  Remove value {i + 1}
                </Button>
              )}
            </div>
          ))}
          {canManage && (
            <Button
              className="mt-3"
              onClick={() =>
                setDraft((d) => ({
                  ...d,
                  values: [...d.values, { key: '', en: '', ar: '', colorHex: '' }],
                }))
              }
            >
              Add value
            </Button>
          )}
        </fieldset>
      </Drawer>
      <ConfirmDialog
        open={confirmDelete}
        title="Delete this attribute?"
        confirmLabel="Delete attribute"
        danger
        busy={remove.isPending}
        onConfirm={() => remove.mutate()}
        onCancel={() => setConfirmDelete(false)}
      >
        Attributes that products still use cannot be deleted.
      </ConfirmDialog>
    </>
  );
}
