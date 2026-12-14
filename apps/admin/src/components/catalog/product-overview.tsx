'use client';

import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { type ReactNode, useEffect, useId, useState } from 'react';
import { useScope } from '@/components/scope-context';
import { SaveBar, SplitLayout, StatusTag } from '@/components/ui/kit';
import { SetThumbs } from './extras-parts';
import { Alert, Button, cx, FIELD_CONTROL } from '@/components/ui/primitives';
import { errorMessage, useCan } from '@/lib/auth';
import { primaryDomain, useBrandDetails } from '@/lib/brands';
import {
  type Attribute,
  type Product,
  type Taxon,
  fromLocalInput,
  fromMinor,
  itemsOf,
  labelIn,
  mediaUrl,
  nameIn,
  toLocalInput,
  toMinor,
  useCatalog,
  useDraft,
} from '@/lib/catalog';

export type Panel =
  'details' | 'content' | 'organise' | 'variations' | 'pricing' | 'options' | 'addons' | 'media';

interface PriceRow {
  marketId: string;
  currency: string;
  variationId: string | null;
  regular: number;
  sale: number | null;
  saleStartsAt: string | null;
  saleEndsAt: string | null;
}
interface Variation {
  id: string;
  sku: string;
  active: boolean;
  values: Array<{ attributeId: string; attributeValueId: string }>;
}
interface ProductAttribute {
  attributeId: string;
  drivesVariations: boolean;
  visible: boolean;
  sortOrder: number;
  values: Array<{ id: string }>;
}
interface Photo {
  id: string;
  isPrimary: boolean;
}
interface AddonGroup {
  translations?: Array<{ language: string; label: string }>;
  key?: string;
  items?: unknown[];
}

interface Cell {
  regular: string;
  sale: string;
  starts: string;
  ends: string;
}
type Status = 'PUBLISHED' | 'DRAFT' | 'SCHEDULED';
interface Draft {
  text: Record<string, { name: string; description: string }>;
  status: Status;
  publishAt: string;
  unpublishAt: string;
  branchIds: string[];
  marketIds: string[];
  primary: string;
  categoryIds: string[];
  collectionIds: string[];
  tagIds: string[];
  colourIds: string[];
  sku: string;
  variations: Record<string, { sku: string; active: boolean }>;
  prices: Record<string, Cell>;
  photos: Photo[];
}

const LANGUAGES = [
  { code: 'en', label: 'English', dir: 'ltr' as const },
  { code: 'ar', label: 'العربية', dir: 'rtl' as const },
];
const priceKey = (variationId: string | null, marketId: string, currency: string) =>
  `${variationId ?? 'product'}|${marketId}|${currency}`;
const EMPTY: Cell = { regular: '', sale: '', starts: '', ends: '' };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const INPUT = cx(FIELD_CONTROL, 'border-line-strong');

function Card({
  title,
  action,
  children,
  flush,
}: {
  title?: string;
  action?: ReactNode;
  children: ReactNode;
  flush?: boolean;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={title ? id : undefined}
      aria-label={title ? undefined : 'Name and description'}
      className="mb-4 rounded-lg border border-line bg-surface"
    >
      {title && (
        <div className="flex items-center justify-between gap-3 px-4 pb-1 pt-3.5">
          <h2 id={id} className="text-sm font-semibold">
            {title}
          </h2>
          {action}
        </div>
      )}
      <div className={flush ? 'pt-2' : 'px-4 pb-4 pt-3'}>{children}</div>
    </section>
  );
}

function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="mt-3 first:mt-0">
      <label htmlFor={id} className="mb-1 block text-[13px] font-medium">
        {label}
      </label>
      {children(id)}
    </div>
  );
}

/** Chosen items as removable chips, with a "+ Add" list of the rest. */
function Chips({
  label,
  all,
  chosen,
  disabled,
  onChange,
}: {
  label: string;
  all: Array<{ id: string; label: string; colour?: string | null }>;
  chosen: string[];
  disabled: boolean;
  onChange: (ids: string[]) => void;
}) {
  const rest = all.filter((x) => !chosen.includes(x.id));
  return (
    <div className="mt-3 first:mt-0">
      <p className="mb-1 text-[13px] font-medium">{label}</p>
      <ul aria-label={label} className="flex flex-wrap items-center gap-1.5">
        {all
          .filter((x) => chosen.includes(x.id))
          .map((x) => (
            <li
              key={x.id}
              className="inline-flex h-[26px] items-center gap-1.5 rounded-md bg-sunken ps-2 pe-1 text-[13px]"
            >
              {x.colour && (
                <span
                  aria-hidden
                  className="size-3 rounded-full border border-line-strong"
                  style={{ background: x.colour }}
                />
              )}
              {x.label}
              <button
                type="button"
                disabled={disabled}
                aria-label={`Remove ${x.label} from ${label}`}
                onClick={() => onChange(chosen.filter((id) => id !== x.id))}
                className="grid size-5 place-items-center rounded-sm text-muted hover:text-ink"
              >
                <X size={12} aria-hidden />
              </button>
            </li>
          ))}
        {chosen.length === 0 && (disabled || rest.length === 0) && (
          <li className="text-[13px] text-muted">None</li>
        )}
        {!disabled && rest.length > 0 && (
          <li>
            <select
              aria-label={`Add to ${label}`}
              value=""
              onChange={(e) => e.target.value && onChange([...chosen, e.target.value])}
              className="h-[26px] w-20 rounded-md border border-dashed border-line-strong bg-surface px-1 text-[13px]"
            >
              <option value="">+ Add</option>
              {rest.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.label}
                </option>
              ))}
            </select>
          </li>
        )}
      </ul>
    </div>
  );
}

/**
 * The product page of the approved design: what is edited every day on one screen, saved together.
 * Less frequent settings open in side panels (`onOpen`).
 */
export function ProductOverview({
  product,
  canEdit,
  refresh,
  onOpen,
  onDirty,
}: {
  product: Product;
  canEdit: boolean;
  refresh: () => Promise<unknown>;
  onOpen: (panel: Panel) => void;
  onDirty: (dirty: boolean) => void;
}) {
  const { brandId, api } = useCatalog();
  const { markets, branches } = useScope();
  const canPublish = useCan('products.publish');
  const domain = primaryDomain(useBrandDetails(), brandId);
  const canPrice = useCan('pricing.edit') && canEdit;
  const [language, setLanguage] = useState('en');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [version, setVersion] = useState(0);
  const [dragged, setDragged] = useState<number | null>(null);

  const key = (part: string) => ['catalog', brandId, 'product', product.id, part];
  const prices = useQuery({
    queryKey: key('prices'),
    queryFn: () => api.get<PriceRow[]>(`products/${product.id}/prices`),
  });
  const variations = useQuery({
    queryKey: key('variations'),
    enabled: product.type === 'VARIABLE',
    queryFn: () => api.get<Variation[]>(`products/${product.id}/variations`),
  });
  const attributes = useQuery({
    queryKey: key('attributes'),
    queryFn: () => api.get<ProductAttribute[]>(`products/${product.id}/attributes`),
  });
  const gallery = useQuery({
    queryKey: key('media'),
    queryFn: () => api.get<{ items: Photo[] }>(`products/${product.id}/media`),
  });
  const addons = useQuery({
    queryKey: key('addons'),
    queryFn: () => api.get<{ groups: AddonGroup[] }>(`products/${product.id}/addons`),
  });
  const extras = useQuery({
    queryKey: key('extras'),
    queryFn: () =>
      api.get<{
        offered: Array<{
          id: string;
          label: string;
          level: string;
          itemCount: number;
          preview: Array<{ label: string; mediaAssetId: string | null }>;
        }>;
      }>(`extras/product/${product.id}`),
  });
  const library = useQuery({
    queryKey: ['catalog', brandId, 'attributes'],
    queryFn: async () =>
      itemsOf(await api.get<Attribute[] | { items: Attribute[] }>('attributes?pageSize=200')),
  });
  const taxa = (kind: 'categories' | 'collections' | 'tags') => ({
    queryKey: ['catalog', brandId, kind],
    queryFn: async () => itemsOf(await api.get<Taxon[] | { items: Taxon[] }>(kind)),
  });
  const categories = useQuery(taxa('categories'));
  const collections = useQuery(taxa('collections'));
  const tags = useQuery(taxa('tags'));

  const brandMarkets = markets.filter((m) => m.brandId === brandId);
  const marketSet = new Set(brandMarkets.map((m) => m.id));
  const brandBranches = branches.filter((b) => b.markets.some((l) => marketSet.has(l.marketId)));
  const colourAttribute = library.data?.find((a) => a.values.some((v) => v.colorHex));
  const linked = attributes.data?.find((a) => a.attributeId === colourAttribute?.id);

  const build = (): Draft => ({
    text: Object.fromEntries(
      LANGUAGES.map((l) => {
        const t = product.translations.find((x) => x.language === l.code);
        return [l.code, { name: t?.name ?? '', description: t?.description ?? '' }];
      }),
    ),
    status:
      product.visibility === 'scheduled'
        ? 'SCHEDULED'
        : product.status === 'PUBLISHED'
          ? 'PUBLISHED'
          : 'DRAFT',
    publishAt: toLocalInput(product.publishAt),
    unpublishAt: toLocalInput(product.unpublishAt),
    branchIds: product.branchIds,
    marketIds: product.marketIds,
    primary: product.primaryCategoryId ?? '',
    categoryIds: product.categoryIds.filter((id) => id !== product.primaryCategoryId),
    collectionIds: product.collectionIds,
    tagIds: product.tagIds,
    colourIds: linked?.values.map((v) => v.id) ?? [],
    sku: product.sku ?? '',
    variations: Object.fromEntries(
      (variations.data ?? []).map((v) => [v.id, { sku: v.sku, active: v.active }]),
    ),
    prices: Object.fromEntries(
      (prices.data ?? []).map((p) => [
        priceKey(p.variationId, p.marketId, p.currency),
        {
          regular: fromMinor(p.regular, p.currency),
          sale: p.sale === null ? '' : fromMinor(p.sale, p.currency),
          starts: toLocalInput(p.saleStartsAt),
          ends: toLocalInput(p.saleEndsAt),
        },
      ]),
    ),
    photos: (gallery.data?.items ?? []).map((x) => ({ id: x.id, isPrimary: x.isPrimary })),
  });

  const queries = [prices, attributes, gallery, library];
  const loaded = queries.every((q) => q.data) && (product.type !== 'VARIABLE' || !!variations.data);
  // Rebuilt whenever the server's copy changes (after saving here or in a side panel).
  const source = loaded
    ? JSON.stringify([
        version,
        product,
        prices.data,
        variations.data,
        attributes.data,
        gallery.data,
      ])
    : null;
  const [base] = useDraft<Draft | null>(source, build, null);
  const [draft, setDraft] = useDraft<Draft | null>(source, build, null);
  const dirty = !!draft && !!base && !same(draft, base);
  useEffect(() => onDirty(dirty), [dirty, onDirty]);

  if (!draft || !base) {
    const failed = [...queries, variations].find((q) => q.isError);
    return failed ? (
      <Alert tone="danger">{errorMessage(failed.error, 'We could not load this product.')}</Alert>
    ) : (
      <p role="status" className="text-[13px] text-muted">
        Loading the product…
      </p>
    );
  }

  const change = (patch: Partial<Draft>) => {
    setSaved(false);
    setDraft({ ...draft, ...patch });
  };

  async function save() {
    if (!draft || !base) return;
    const changed = (...keys: Array<keyof Draft>) => keys.some((k) => !same(draft[k], base[k]));
    const path = `products/${product.id}`;
    setBusy(true);
    setError(null);
    try {
      // Prices are read from the form first, so a typing mistake stops before anything is saved.
      let priceRows: unknown[] | null = null;
      if (changed('prices')) {
        priceRows = Object.entries(draft.prices).flatMap(([k, cell]) => {
          if (cell.regular.trim() === '') return [];
          const [target, marketId, currency] = k.split('|') as [string, string, string];
          const regular = toMinor(cell.regular, currency);
          if (regular === null) throw new Error('Enter a valid price.');
          const sale = cell.sale.trim() === '' ? undefined : toMinor(cell.sale, currency);
          if (sale === null) throw new Error('Enter a valid sale price.');
          if (sale !== undefined && sale >= regular) {
            throw new Error('A sale price must be lower than the price.');
          }
          return [
            {
              marketId,
              currency,
              regular,
              ...(target !== 'product' && { variationId: target }),
              ...(sale !== undefined && {
                sale,
                ...(cell.starts && { saleStartsAt: fromLocalInput(cell.starts) }),
                ...(cell.ends && { saleEndsAt: fromLocalInput(cell.ends) }),
              }),
            },
          ];
        });
      }
      if (changed('text')) {
        if (!draft.text.en!.name.trim()) throw new Error('Enter the English name.');
        for (const l of LANGUAGES) {
          const next = draft.text[l.code]!;
          if (same(next, base.text[l.code])) continue;
          const had = product.translations.find((t) => t.language === l.code);
          if (next.name.trim()) {
            await api.put(`${path}/translations/${l.code}`, {
              name: next.name.trim(),
              ...(had?.slug && { slug: had.slug }),
              shortDescription: had?.shortDescription ?? null,
              description: next.description.trim() || null,
              seoTitle: had?.seoTitle ?? null,
              seoDescription: had?.seoDescription ?? null,
            });
          } else if (had) await api.del(`${path}/translations/${l.code}`);
        }
      }
      if (changed('primary', 'categoryIds', 'collectionIds', 'tagIds')) {
        await api.put(`${path}/taxonomy`, {
          primaryCategoryId: draft.primary || null,
          categoryIds: [...new Set([draft.primary, ...draft.categoryIds].filter(Boolean))],
          collectionIds: draft.collectionIds,
          tagIds: draft.tagIds,
        });
      }
      if (changed('marketIds', 'branchIds')) {
        await api.put(`${path}/availability`, {
          marketIds: draft.marketIds,
          branchIds: draft.branchIds,
        });
      }
      if (changed('colourIds') && colourAttribute) {
        const others = (attributes.data ?? []).filter((a) => a.attributeId !== colourAttribute.id);
        const colour = draft.colourIds.length
          ? [
              {
                attributeId: colourAttribute.id,
                drivesVariations: linked?.drivesVariations ?? false,
                visible: linked?.visible ?? true,
                sortOrder: linked?.sortOrder ?? others.length,
                valueIds: draft.colourIds,
              },
            ]
          : [];
        await api.put(`${path}/attributes`, {
          attributes: [
            ...others.map((a) => ({
              attributeId: a.attributeId,
              drivesVariations: a.drivesVariations,
              visible: a.visible,
              sortOrder: a.sortOrder,
              valueIds: a.values.map((v) => v.id),
            })),
            ...colour,
          ],
        });
      }
      if (changed('sku') && product.type !== 'VARIABLE') {
        await api.patch(path, { sku: draft.sku.trim() || null });
      }
      if (changed('variations')) {
        await api.patch(`${path}/variations`, {
          items: Object.entries(draft.variations)
            .filter(([id, v]) => !same(v, base.variations[id]))
            .map(([id, v]) => ({ id, sku: v.sku.trim(), active: v.active })),
        });
      }
      if (priceRows) await api.put(`${path}/prices`, { prices: priceRows });
      if (changed('photos')) {
        await api.put(`${path}/media`, {
          items: draft.photos.map((x) => ({ mediaAssetId: x.id, isPrimary: x.isPrimary })),
        });
      }
      if (changed('status', 'publishAt', 'unpublishAt')) {
        const scheduled = draft.status === 'SCHEDULED';
        if (scheduled && !draft.publishAt && !draft.unpublishAt) {
          throw new Error('Choose when to publish or hide the product.');
        }
        if (changed('publishAt', 'unpublishAt') || base.status === 'SCHEDULED') {
          await api.patch(path, {
            publishAt: scheduled ? (fromLocalInput(draft.publishAt) ?? null) : null,
            unpublishAt: scheduled ? (fromLocalInput(draft.unpublishAt) ?? null) : null,
          });
        }
        if (draft.status === 'DRAFT') {
          if (product.status !== 'DRAFT') await api.post(`${path}/unpublish`);
        } else if (product.status !== 'PUBLISHED') await api.post(`${path}/publish`);
      }
      // Fields stay locked until the saved copy is back, so nothing typed meanwhile is overwritten.
      await refresh();
      setVersion((v) => v + 1);
      setSaved(true);
    } catch (e) {
      setError(
        e instanceof Error && !('status' in e) ? e.message : errorMessage(e, 'We could not save.'),
      );
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  const open = (panel: Panel, label: string, text = 'Edit') => (
    <Button
      size="sm"
      aria-label={label}
      disabled={dirty}
      title={dirty ? 'Save or discard your changes first' : undefined}
      onClick={() => onOpen(panel)}
    >
      {text}
    </Button>
  );

  const text = draft.text[language]!;
  const current = LANGUAGES.find((l) => l.code === language)!;
  const soldIn = brandMarkets.filter((m) => draft.marketIds.includes(m.id));
  const targets =
    product.type === 'VARIABLE'
      ? (variations.data ?? []).map((v) => ({
          id: v.id as string | null,
          label:
            v.values
              .map((x) => {
                const value = library.data
                  ?.find((a) => a.id === x.attributeId)
                  ?.values.find((y) => y.id === x.attributeValueId);
                return value ? labelIn(value.translations) : '';
              })
              .filter(Boolean)
              .join(' / ') || v.sku,
        }))
      : [{ id: null as string | null, label: 'Product' }];
  const axis = (attributes.data ?? [])
    .filter((a) => a.drivesVariations)
    .map((a) => {
      const found = library.data?.find((x) => x.id === a.attributeId);
      return found ? labelIn(found.translations) : '';
    })
    .filter(Boolean)
    .join(' / ');
  const rows = targets.flatMap((t) =>
    (soldIn.length ? soldIn : [null]).flatMap((m) =>
      (m?.currencies ?? [null]).map((c) => ({ t, m, currency: c?.currencyCode ?? null })),
    ),
  );
  const setCell = (k: string, patch: Partial<Cell>) =>
    change({ prices: { ...draft.prices, [k]: { ...(draft.prices[k] ?? EMPTY), ...patch } } });
  const move = (from: number, to: number) => {
    if (to < 0 || to >= draft.photos.length || from === to) return;
    const next = draft.photos.slice();
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item!);
    change({ photos: next.map((x, i) => ({ ...x, isPrimary: i === 0 })) });
  };
  const options = (list: Taxon[] | undefined) =>
    (list ?? []).map((t) => ({ id: t.id, label: nameIn(t.translations) }));
  const english = product.translations.find((t) => t.language === 'en');
  const toggleId = (list: string[], id: string) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  const statuses: Array<{ id: Status; label: string; help: string }> = [
    {
      id: 'PUBLISHED',
      label: 'Published',
      help: domain ? `Visible on ${domain}` : 'Visible to customers',
    },
    { id: 'DRAFT', label: 'Draft', help: 'Hidden from customers' },
    { id: 'SCHEDULED', label: 'Scheduled', help: 'Publish and hide on set dates' },
  ];

  const main = (
    <>
      <Card>
        <Field label="Name">
          {(id) => (
            <input
              id={id}
              dir={current.dir}
              lang={current.code}
              disabled={!canEdit}
              value={text.name}
              onChange={(e) =>
                change({ text: { ...draft.text, [language]: { ...text, name: e.target.value } } })
              }
              className={cx(INPUT, 'h-9')}
            />
          )}
        </Field>
        <Field label="Description">
          {(id) => (
            <textarea
              id={id}
              dir={current.dir}
              lang={current.code}
              rows={5}
              disabled={!canEdit}
              value={text.description}
              onChange={(e) =>
                change({
                  text: { ...draft.text, [language]: { ...text, description: e.target.value } },
                })
              }
              className={cx(INPUT, '!h-32 py-2')}
            />
          )}
        </Field>
        <div className="mt-2 flex items-center gap-1 border-b border-line">
          {LANGUAGES.map((l) => (
            <button
              key={l.code}
              type="button"
              aria-pressed={l.code === language}
              onClick={() => setLanguage(l.code)}
              className={cx(
                '-mb-px flex items-center gap-2 border-b-2 px-3 py-2 text-[13px] font-medium',
                l.code === language
                  ? 'border-ink text-ink'
                  : 'border-transparent text-muted hover:text-ink',
              )}
            >
              <span lang={l.code}>{l.label}</span>
              {!draft.text[l.code]!.name.trim() && <StatusTag value="PENDING" label="Missing" />}
            </button>
          ))}
          <span className="ms-auto pb-1">
            {open('content', 'Edit short description, address and search text', 'More text')}
          </span>
        </div>
      </Card>

      <Card
        title="Photos"
        action={
          <span className="flex items-center gap-3">
            <span className="hidden text-[13px] text-muted sm:inline">
              Drag to reorder. The first is the main photo.
            </span>
            {open('media', 'Add or remove photos', 'Manage')}
          </span>
        }
      >
        <ol aria-label="Photos" className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {draft.photos.map((x, i) => (
            <li
              key={x.id}
              draggable={canEdit}
              onDragStart={() => setDragged(i)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (dragged !== null) move(dragged, i);
                setDragged(null);
              }}
              className={cx('relative', i === 0 && 'col-span-2 row-span-2')}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={mediaUrl(brandId!, x.id, 'medium')}
                alt={i === 0 ? 'Main photo' : `Photo ${i + 1}`}
                className="aspect-square w-full rounded-md border border-line object-cover"
              />
              {canEdit && i > 0 && (
                // Dragging is a mouse shortcut; this does the same from the keyboard.
                <button
                  type="button"
                  onClick={() => move(i, 0)}
                  className="sr-only rounded-sm bg-surface px-2 text-xs focus:not-sr-only focus:absolute focus:bottom-1 focus:start-1"
                >
                  Make photo {i + 1} the main photo
                </button>
              )}
            </li>
          ))}
          <li>
            <button
              type="button"
              disabled={dirty || !canEdit}
              onClick={() => onOpen('media')}
              className="grid aspect-square w-full place-items-center rounded-md border border-dashed border-line-strong p-2 text-center text-[13px] text-muted hover:bg-hover"
            >
              Add photos
            </button>
          </li>
        </ol>
      </Card>

      <Card
        flush
        title="Sizes and prices"
        action={
          <span className="flex gap-1.5">
            {product.type === 'VARIABLE' &&
              open('variations', 'Edit sizes and options', 'Edit options')}
            {open('pricing', 'Sale dates and price preview', 'Sale dates')}
          </span>
        }
      >
        {product.type === 'VARIABLE' && targets.length === 0 ? (
          <p className="px-4 pb-4 text-[13px] text-muted">
            No sizes yet. Choose “Edit options” to create them.
          </p>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="tabular w-full min-w-[34rem] text-[13px]">
              <caption className="sr-only">Sizes and prices</caption>
              <thead>
                <tr className="border-y border-line bg-raised text-xs text-muted">
                  {[axis || 'Size', 'SKU', 'Price', 'Sale price', 'Available'].map((h) => (
                    <th key={h} scope="col" className="px-4 py-2 text-start font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map(({ t, m, currency }) => {
                  const k = m && currency ? priceKey(t.id, m.id, currency) : null;
                  const cell = (k && draft.prices[k]) || EMPTY;
                  const where = `${t.label} ${m?.code.toUpperCase() ?? ''} ${currency ?? ''}`;
                  const variation = t.id ? draft.variations[t.id] : null;
                  const money = (label: string, field: 'regular' | 'sale') => (
                    <td className="px-4 py-1.5">
                      <span className="flex items-center gap-1.5">
                        <span className="text-xs text-muted">{currency}</span>
                        <input
                          aria-label={`${label} ${where}`}
                          inputMode="decimal"
                          disabled={!canPrice || !k}
                          value={cell[field]}
                          placeholder="—"
                          onChange={(e) => k && setCell(k, { [field]: e.target.value })}
                          className={cx(INPUT, 'tabular h-8 !w-28 text-end')}
                        />
                      </span>
                    </td>
                  );
                  return (
                    <tr key={`${t.id}-${m?.id}-${currency}`} className="border-b border-line">
                      <th scope="row" className="px-4 py-1.5 text-start font-normal">
                        {t.label}
                      </th>
                      <td className="px-4 py-1.5">
                        <input
                          aria-label={`SKU ${where}`}
                          disabled={!canEdit}
                          value={variation ? variation.sku : draft.sku}
                          onChange={(e) =>
                            variation
                              ? change({
                                  variations: {
                                    ...draft.variations,
                                    [t.id!]: { ...variation, sku: e.target.value },
                                  },
                                })
                              : change({ sku: e.target.value })
                          }
                          className={cx(INPUT, 'h-8 !w-40')}
                        />
                      </td>
                      {money('Price', 'regular')}
                      {money('Sale price', 'sale')}
                      <td className="px-4 py-1.5">
                        {variation ? (
                          <input
                            type="checkbox"
                            role="switch"
                            aria-label={`Available ${where}`}
                            disabled={!canEdit}
                            checked={variation.active}
                            onChange={(e) =>
                              change({
                                variations: {
                                  ...draft.variations,
                                  [t.id!]: { ...variation, active: e.target.checked },
                                },
                              })
                            }
                            className="switch"
                          />
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="px-4 py-3 text-[13px] text-muted">
          {soldIn.length === 0
            ? 'Tick a market under “Sold from” to enter prices.'
            : 'Delivery and add-ons are charged separately.'}
        </p>
      </Card>

      <Card
        flush
        title={product.type === 'BUNDLE' ? 'Extras and bundle' : 'Extras'}
        action={open('addons', 'Edit extras')}
      >
        {(() => {
          const shared = extras.data?.offered ?? [];
          const own = addons.data?.groups ?? [];
          if (shared.length + own.length === 0) {
            return (
              <p className="px-4 pb-4 text-[13px] text-muted">
                No extras are offered with this product.
              </p>
            );
          }
          const rows = [
            ...shared.map((s) => ({
              id: s.id,
              label: s.label,
              count: s.itemCount,
              preview: s.preview,
              note: s.level === 'PRODUCT' ? 'Added to this product' : 'From your Extras library',
            })),
            ...own.map((g, i) => ({
              id: `own-${i}`,
              label: g.translations?.find((x) => x.language === 'en')?.label ?? g.key ?? 'Extras',
              count: g.items?.length ?? 0,
              preview: [],
              note: 'Only this product',
            })),
          ];
          return (
            <ul>
              {rows.map((r) => (
                <li
                  key={r.id}
                  className="flex items-center gap-3 border-t border-line px-4 py-2.5 text-[13px]"
                >
                  <SetThumbs preview={r.preview} total={r.count} size="sm" />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{r.label}</span>
                    <span className="block text-xs text-muted">
                      {r.note} · {r.count} {r.count === 1 ? 'choice' : 'choices'}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          );
        })()}
      </Card>

      <Card title="Customisation" action={open('options', 'Edit customisation options')}>
        <p className="text-[13px] text-muted">
          Choices the customer makes when ordering, such as a card message.
        </p>
      </Card>
    </>
  );

  const side = (
    <>
      <Card title="Status">
        <div role="radiogroup" aria-label="Status">
          {statuses.map((s) => (
            <label key={s.id} className="flex gap-2.5 py-1.5 text-[13px]">
              <input
                type="radio"
                name="product-status"
                checked={draft.status === s.id}
                disabled={!canPublish || product.status === 'ARCHIVED'}
                onChange={() => change({ status: s.id })}
                aria-label={s.label}
                className="mt-0.5 accent-action"
              />
              <span>
                {s.label}
                <span className="block text-xs text-muted">{s.help}</span>
              </span>
            </label>
          ))}
        </div>
        {draft.status === 'SCHEDULED' &&
          (['publishAt', 'unpublishAt'] as const).map((f) => (
            <Field key={f} label={f === 'publishAt' ? 'Publish at' : 'Hide at'}>
              {(id) => (
                <input
                  id={id}
                  type="datetime-local"
                  value={draft[f]}
                  onChange={(e) => change({ [f]: e.target.value })}
                  className={cx(INPUT, 'h-9')}
                />
              )}
            </Field>
          ))}
      </Card>

      <Card title="Sold from">
        {brandMarkets.map((m) => (
          <label key={m.id} className="flex items-center gap-2.5 py-1 text-[13px]">
            <input
              type="checkbox"
              disabled={!canEdit}
              checked={draft.marketIds.includes(m.id)}
              onChange={() => change({ marketIds: toggleId(draft.marketIds, m.id) })}
              className="accent-action"
            />
            {m.code.toUpperCase()} · {m.country.name}
          </label>
        ))}
        {brandBranches.length > 0 && (
          <fieldset className="mt-3 border-t border-line pt-2">
            <legend className="sr-only">Branches that may prepare it</legend>
            {brandBranches.map((b) => (
              <label key={b.id} className="flex gap-2.5 py-1 text-[13px]">
                <input
                  type="checkbox"
                  disabled={!canEdit}
                  checked={draft.branchIds.includes(b.id)}
                  onChange={() => change({ branchIds: toggleId(draft.branchIds, b.id) })}
                  className="mt-0.5 accent-action"
                />
                <span>
                  {b.name}
                  {b.city && <span className="block text-xs text-muted">{b.city}</span>}
                </span>
              </label>
            ))}
            <p className="mt-1 text-xs text-muted">Which branches may prepare it. Optional.</p>
          </fieldset>
        )}
      </Card>

      <Card title="Organisation">
        <Field label="Main category">
          {(id) => (
            <select
              id={id}
              disabled={!canEdit}
              value={draft.primary}
              onChange={(e) =>
                change({
                  primary: e.target.value,
                  categoryIds: draft.categoryIds.filter((x) => x !== e.target.value),
                })
              }
              className={cx(INPUT, 'h-9')}
            >
              <option value="">None</option>
              {options(categories.data).map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Chips
          label="Also in"
          disabled={!canEdit}
          all={options(categories.data).filter((o) => o.id !== draft.primary)}
          chosen={draft.categoryIds}
          onChange={(categoryIds) => change({ categoryIds })}
        />
        {colourAttribute && (
          <Chips
            label="Colours"
            disabled={!canEdit}
            all={colourAttribute.values.map((v) => ({
              id: v.id,
              label: labelIn(v.translations),
              colour: v.colorHex,
            }))}
            chosen={draft.colourIds}
            onChange={(colourIds) => change({ colourIds })}
          />
        )}
        <Chips
          label="Collections"
          disabled={!canEdit}
          all={options(collections.data)}
          chosen={draft.collectionIds}
          onChange={(collectionIds) => change({ collectionIds })}
        />
        <Chips
          label="Tags"
          disabled={!canEdit}
          all={options(tags.data)}
          chosen={draft.tagIds}
          onChange={(tagIds) => change({ tagIds })}
        />
        <div className="mt-3">{open('organise', 'Edit related products and more', 'More')}</div>
      </Card>

      <Card title="Selling rules" action={open('details', 'Edit selling rules')}>
        <p className="text-[13px] text-muted">
          {product.madeToOrder ? 'Made to order' : 'Sold from stock'}
          {product.prepTimeMinutes ? ` · ${product.prepTimeMinutes} min to prepare` : ''}
          {` · minimum ${product.minQuantity}`}
          {product.maxQuantity ? `, maximum ${product.maxQuantity}` : ''}
        </p>
      </Card>

      <Card title="Search engine listing" action={open('content', 'Edit search engine listing')}>
        <p className="truncate text-[15px] text-link">{english?.seoTitle || english?.name}</p>
        <p className="truncate text-xs text-ok">
          {domain ?? ''}/{english?.slug}
        </p>
        <p className="line-clamp-3 text-[13px] text-muted">
          {english?.seoDescription || english?.description || 'No description yet.'}
        </p>
      </Card>
    </>
  );

  return (
    <>
      <SaveBar
        dirty={dirty}
        busy={busy}
        onSave={() => void save()}
        onDiscard={() => {
          setError(null);
          setDraft(base);
        }}
      />
      {error && (
        <Alert tone="danger" className="mb-4">
          {error}
        </Alert>
      )}
      {saved && !dirty && !error && (
        <p role="status" className="mb-3 text-[13px] text-ok">
          Saved.
        </p>
      )}
      <fieldset disabled={busy} className="min-w-0">
        <SplitLayout main={main} side={side} />
      </fieldset>
    </>
  );
}
