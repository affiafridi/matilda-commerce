'use client';

/*
 * The pieces both extras editors share: the library set editor and a product's own add-ons.
 * Choices are shown the way the shop shows them, as photo cards; everything about one choice is
 * edited in one panel, in plain words.
 */

import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ImagePlus,
  Minus,
  Plus,
  Search,
  ShoppingBag,
} from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useScope } from '@/components/scope-context';
import { Drawer } from '@/components/ui/kit';
import { Alert, Button, FIELD_CONTROL, TextField, cx } from '@/components/ui/primitives';
import { errorMessage } from '@/lib/auth';
import { type MediaAsset, type Product, mediaUrl, nameIn, useCatalog } from '@/lib/catalog';
import { money } from '@/lib/commerce';
import { type ItemDraft, emptyItem } from './extras-model';
import { altOf, useMediaLibrary } from './media-screen';
import { type UploadStage, UploadProgress, useSendPicture } from './picture-upload';

/* ------------------------------------------------------------------ data */

/** One price box: a market and currency the brand sells in. */
export interface PriceSlot {
  k: string;
  label: string;
  currency: string;
}

/** The price boxes for the brand's markets, or only the given ones. */
export function usePriceSlots(marketIds?: string[]): PriceSlot[] {
  const { scope, markets } = useScope();
  return markets
    .filter((m) => m.brandId === scope.brandId && (!marketIds || marketIds.includes(m.id)))
    .flatMap((m) =>
      m.currencies.map((c) => ({
        k: `${m.id}|${c.currencyCode}`,
        label: `${m.code.toUpperCase()} ${c.currencyCode}`,
        currency: c.currencyCode,
      })),
    );
}

interface CardPrice {
  marketId: string;
  currency: string;
  amount: number;
}
export interface ProductCard {
  id: string;
  type: string;
  name: string;
  imageId: string | null;
  prices: CardPrice[];
  variations: Array<{ id: string; label: string; imageId: string | null; prices: CardPrice[] }>;
}

/** Name, photo, variations and prices of the products used as choices. */
export function useProductCards(ids: string[]) {
  const { brandId, api } = useCatalog();
  const wanted = [...new Set(ids.filter(Boolean))].sort();
  const q = useQuery({
    queryKey: ['catalog', brandId, 'product-cards', wanted.join(',')],
    enabled: !!brandId && wanted.length > 0,
    queryFn: () =>
      api.get<{ products: ProductCard[] }>(`extras/product-cards?ids=${wanted.join(',')}`),
    staleTime: 60_000,
  });
  return useMemo(() => new Map((q.data?.products ?? []).map((p) => [p.id, p])), [q.data]);
}

const firstPrice = (prices: CardPrice[]) => {
  const p = prices[0];
  return p ? money(p.amount, p.currency) : null;
};

/** What a product choice costs: its variation's price, else the product's. */
function productPrice(card: ProductCard | undefined, variationId: string) {
  if (!card) return null;
  const v = card.variations.find((x) => x.id === variationId);
  return firstPrice(v ? v.prices : card.prices);
}

/* ------------------------------------------------------------------ the grid */

/** Choices as rows in the order customers see them: photo, name, price and limit at a glance. */
export function ChoiceGrid({
  items,
  onChange,
  slots,
  canEdit,
  canPrice,
  excludeProductId,
}: {
  items: ItemDraft[];
  onChange: (next: ItemDraft[]) => void;
  slots: PriceSlot[];
  canEdit: boolean;
  canPrice: boolean;
  /** A product cannot be offered as an extra of itself. */
  excludeProductId?: string;
}) {
  const { brandId } = useCatalog();
  const [editing, setEditing] = useState<number | ItemDraft['kind'] | null>(null);
  const [dialogKey, setDialogKey] = useState(0);
  const cards = useProductCards(items.map((i) => (i.kind === 'PRODUCT' ? i.productId : '')));
  const open = (n: number | ItemDraft['kind']) => {
    setEditing(n);
    setDialogKey((k) => k + 1);
  };
  const move = (n: number, by: -1 | 1) => {
    const next = [...items];
    const [it] = next.splice(n, 1);
    if (it) next.splice(n + by, 0, it);
    onChange(next);
  };

  return (
    <>
      {items.length > 0 ? (
        <ul className="divide-y divide-line overflow-hidden rounded-md border border-line bg-surface">
          {items.map((it, n) => {
            const card = it.kind === 'PRODUCT' ? cards.get(it.productId) : undefined;
            const variation = card?.variations.find((v) => v.id === it.variationId);
            const photo =
              it.kind === 'PRODUCT' ? (variation?.imageId ?? card?.imageId) : it.mediaAssetId;
            const slot = slots[0];
            const own = slot ? it.charges[slot.k]?.trim() : '';
            const price =
              it.kind === 'PRODUCT'
                ? productPrice(card, it.variationId)
                : own && slot
                  ? `+ ${slot.currency} ${own}`
                  : null;
            const name = (it.kind === 'PRODUCT' ? card?.name : null) || it.en || 'Untitled';
            const limit = Number(it.maxQuantity) || 1;
            return (
              <li key={n} className="flex items-center gap-1 pe-2 ps-1.5 hover:bg-raised">
                {canEdit && items.length > 1 && (
                  <span className="flex shrink-0 flex-col">
                    <OrderButton
                      label={`Move ${name} up`}
                      disabled={n === 0}
                      onClick={() => move(n, -1)}
                    >
                      <ChevronUp size={14} aria-hidden />
                    </OrderButton>
                    <OrderButton
                      label={`Move ${name} down`}
                      disabled={n === items.length - 1}
                      onClick={() => move(n, 1)}
                    >
                      <ChevronDown size={14} aria-hidden />
                    </OrderButton>
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => open(n)}
                  aria-label={`${canEdit ? 'Edit' : 'View'} ${name}`}
                  className="flex min-w-0 flex-1 items-center gap-3 rounded-md px-1.5 py-2 text-start focus-visible:shadow-[0_0_0_2px_var(--focus)] focus-visible:outline-none"
                >
                  <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-md border border-line bg-sunken text-muted">
                    {photo && brandId ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={mediaUrl(brandId, photo, 'thumbnail')}
                        alt=""
                        className="size-full object-cover"
                      />
                    ) : it.kind === 'PRODUCT' ? (
                      <ShoppingBag size={16} aria-hidden />
                    ) : (
                      <ImagePlus size={16} aria-hidden />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-ink">{name}</span>
                    <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted">
                      {it.kind === 'PRODUCT' ? (
                        <span className="truncate">
                          Your product{variation ? ` · ${variation.label}` : ''}
                        </span>
                      ) : it.ar ? (
                        <span dir="rtl" lang="ar" className="truncate">
                          {it.ar}
                        </span>
                      ) : (
                        <span className="text-warn">No Arabic name</span>
                      )}
                      {!photo && it.kind === 'INLINE' && <span aria-hidden>·</span>}
                      {!photo && it.kind === 'INLINE' && <span>No photo</span>}
                    </span>
                  </span>
                  <span className="hidden w-20 shrink-0 text-end text-xs text-muted sm:block">
                    Up to {limit}
                  </span>
                  <span className="w-28 shrink-0 text-end text-[13px]">
                    {price ? (
                      <span className="tabular text-ink">{price}</span>
                    ) : (
                      <span className="text-xs text-warn">No price</span>
                    )}
                  </span>
                  <ChevronRight
                    size={16}
                    aria-hidden
                    className="shrink-0 text-muted rtl:rotate-180"
                  />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-md border border-dashed border-line-strong px-4 py-5 text-center text-[13px] text-muted">
          {canEdit ? 'No choices yet. Add the first thing customers can pick.' : 'No choices yet.'}
        </p>
      )}
      {canEdit && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" onClick={() => open('INLINE')}>
            <Plus size={14} aria-hidden /> Add a new choice
          </Button>
          <Button size="sm" onClick={() => open('PRODUCT')}>
            <ShoppingBag size={14} aria-hidden /> Add one of your products
          </Button>
        </div>
      )}
      <ChoiceDialog
        key={dialogKey}
        open={editing !== null}
        isNew={typeof editing !== 'number'}
        initial={
          typeof editing === 'number'
            ? (items[editing] ?? null)
            : editing
              ? emptyItem(editing)
              : null
        }
        slots={slots}
        canEdit={canEdit}
        canPrice={canPrice}
        excludeProductId={excludeProductId}
        onClose={() => setEditing(null)}
        onSave={(item) => {
          onChange(
            typeof editing === 'number'
              ? items.map((x, i) => (i === editing ? item : x))
              : [...items, item],
          );
          setEditing(null);
        }}
        onRemove={
          typeof editing === 'number'
            ? () => {
                onChange(items.filter((_, i) => i !== editing));
                setEditing(null);
              }
            : undefined
        }
      />
    </>
  );
}

function OrderButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="grid h-5 w-6 place-items-center rounded text-muted hover:bg-sunken hover:text-ink disabled:invisible"
    >
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------ one choice */

/** Add or change one choice: its photo, name, price and limit. */
function ChoiceDialog({
  open,
  isNew,
  initial,
  slots,
  canEdit,
  canPrice,
  excludeProductId,
  onClose,
  onSave,
  onRemove,
}: {
  open: boolean;
  isNew: boolean;
  initial: ItemDraft | null;
  slots: PriceSlot[];
  canEdit: boolean;
  canPrice: boolean;
  excludeProductId?: string | undefined;
  onClose: () => void;
  onSave: (item: ItemDraft) => void;
  onRemove?: (() => void) | undefined;
}) {
  const [d, setD] = useState<ItemDraft | null>(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const set = (p: Partial<ItemDraft>) => setD((x) => (x ? { ...x, ...p } : x));
  const cards = useProductCards(d?.kind === 'PRODUCT' ? [d.productId] : []);
  const card = d?.kind === 'PRODUCT' ? cards.get(d.productId) : undefined;

  const done = () => {
    if (!d) return;
    if (d.kind === 'PRODUCT') {
      if (!d.productId) return setProblem('Choose the product.');
      if (card && card.variations.length > 0 && !d.variationId) {
        return setProblem('Choose which size of the product.');
      }
    }
    const en = d.en.trim() || (d.kind === 'PRODUCT' ? (card?.name ?? '') : '');
    if (!en) return setProblem('Give the choice a name.');
    if (d.kind === 'INLINE' && canPrice && !slots.some((s) => d.charges[s.k]?.trim())) {
      return setProblem('Enter the price.');
    }
    onSave({ ...d, en, ar: d.ar.trim() });
  };

  const title = !d
    ? 'Choice'
    : isNew
      ? d.kind === 'PRODUCT'
        ? 'Add one of your products'
        : 'Add a new choice'
      : (d.kind === 'PRODUCT' ? card?.name : null) || d.en || 'Choice';

  return (
    <Drawer
      open={open}
      title={title}
      onClose={onClose}
      footer={
        d &&
        canEdit && (
          <>
            {onRemove && (
              <Button variant="danger" className="me-auto" onClick={onRemove}>
                Remove
              </Button>
            )}
            <Button variant="quiet" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" onClick={done}>
              {isNew ? 'Add choice' : 'Done'}
            </Button>
          </>
        )
      }
    >
      {d && (
        <div className="grid gap-5">
          {problem && <Alert tone="danger">{problem}</Alert>}
          {d.kind === 'INLINE' ? (
            <>
              <PhotoField
                value={d.mediaAssetId}
                alt={d.en}
                disabled={!canEdit}
                onChange={(mediaAssetId) => set({ mediaAssetId })}
              />
              <div className="grid gap-4 sm:grid-cols-2 [&>*]:!mt-0">
                <TextField
                  label="Name customers see"
                  placeholder="Gold balloons"
                  disabled={!canEdit}
                  value={d.en}
                  onChange={(e) => set({ en: e.target.value })}
                />
                <TextField
                  label="Name in Arabic"
                  dir="rtl"
                  lang="ar"
                  help={d.ar.trim() ? undefined : 'Without it, Arabic pages show the English name.'}
                  disabled={!canEdit}
                  value={d.ar}
                  onChange={(e) => set({ ar: e.target.value })}
                />
              </div>
              <div className="grid gap-4 rounded-lg border border-line bg-raised p-4 sm:grid-cols-2">
                {slots.map((s) => (
                  <MoneyField
                    key={s.k}
                    label={slots.length > 1 ? `Price, ${s.label}` : 'Price'}
                    currency={s.currency}
                    disabled={!canEdit || !canPrice}
                    value={d.charges[s.k] ?? ''}
                    onChange={(v) => set({ charges: { ...d.charges, [s.k]: v } })}
                  />
                ))}
                <Stepper
                  label="Most per order line"
                  disabled={!canEdit}
                  value={d.maxQuantity}
                  onChange={(maxQuantity) => set({ maxQuantity })}
                />
                <p className="text-xs text-muted sm:col-span-2">
                  {canPrice
                    ? 'Added to the price of the item it goes with, VAT included. The limit stops someone adding, say, more than 3 balloons.'
                    : 'Changing prices needs the permission to edit prices.'}
                </p>
              </div>
            </>
          ) : (
            <>
              <ProductField
                item={d}
                card={card}
                disabled={!canEdit}
                excludeProductId={excludeProductId}
                onChange={(p, names) => setD((x) => (x ? { ...x, ...p, ...(names ?? {}) } : x))}
              />
              {d.productId && (
                <Stepper
                  label="Most per order line"
                  help="For example 2, if someone may want two of them."
                  disabled={!canEdit}
                  value={d.maxQuantity}
                  onChange={(maxQuantity) => set({ maxQuantity })}
                />
              )}
            </>
          )}
        </div>
      )}
    </Drawer>
  );
}

/* ------------------------------------------------------------------ fields */

/** A price with its currency shown inside the box. */
export function MoneyField({
  label,
  currency,
  value,
  disabled,
  onChange,
}: {
  label: string;
  currency: string;
  value: string;
  disabled?: boolean;
  onChange: (v: string) => void;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-[13px] font-medium">
        {label}
      </label>
      <div className="relative">
        <span
          aria-hidden
          className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-xs text-muted"
        >
          {currency}
        </span>
        <input
          id={id}
          className={cx(FIELD_CONTROL, 'tabular ps-12')}
          inputMode="decimal"
          placeholder="0.00"
          disabled={disabled}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
    </div>
  );
}

/** A small whole number with − and + buttons. */
export function Stepper({
  label,
  help,
  value,
  disabled,
  min = 1,
  onChange,
}: {
  label: string;
  help?: string;
  value: string;
  disabled?: boolean;
  min?: number;
  onChange: (v: string) => void;
}) {
  const id = useId();
  const n = Number(value) || min;
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-[13px] font-medium">
        {label}
      </label>
      <div className="flex w-fit items-center rounded-md border border-line-strong">
        <button
          type="button"
          aria-label={`${label}: one less`}
          disabled={disabled || n <= min}
          onClick={() => onChange(String(n - 1))}
          className="grid size-[34px] place-items-center text-ink-2 hover:bg-hover disabled:opacity-40"
        >
          <Minus size={14} aria-hidden />
        </button>
        <input
          id={id}
          inputMode="numeric"
          disabled={disabled}
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))}
          className="tabular h-[34px] w-12 border-x border-line bg-surface text-center text-sm focus:outline-none"
        />
        <button
          type="button"
          aria-label={`${label}: one more`}
          disabled={disabled}
          onClick={() => onChange(String(n + 1))}
          className="grid size-[34px] place-items-center text-ink-2 hover:bg-hover disabled:opacity-40"
        >
          <Plus size={14} aria-hidden />
        </button>
      </div>
      {help && <p className="mt-1 text-xs text-muted">{help}</p>}
    </div>
  );
}

/** A photo: upload from the computer in one step, or pick one already in the library. */
export function PhotoField({
  value,
  alt,
  disabled,
  onChange,
}: {
  value: string;
  alt: string;
  disabled?: boolean;
  onChange: (mediaAssetId: string) => void;
}) {
  const { brandId } = useCatalog();
  const queryClient = useQueryClient();
  const file = useRef<HTMLInputElement>(null);
  const send = useSendPicture();
  const [stage, setStage] = useState<UploadStage | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [library, setLibrary] = useState(false);
  const busy = stage !== null;

  const upload = async (f: File) => {
    setProblem(null);
    try {
      const asset = await send(
        f,
        {
          altText: alt.trim() || f.name.replace(/\.[a-z0-9]+$/i, ''),
          // The same photo uploaded twice reuses the one already in the library.
          reuse: 'true',
        },
        setStage,
      );
      await queryClient.invalidateQueries({ queryKey: ['catalog', brandId, 'media'] });
      onChange(asset.id);
    } catch (e) {
      setProblem(errorMessage(e, 'The photo could not be uploaded.'));
    } finally {
      setStage(null);
      if (file.current) file.current.value = '';
    }
  };

  return (
    <div>
      <span className="mb-1.5 block text-[13px] font-medium">Photo</span>
      <div className="flex items-start gap-4">
        <div className="grid size-32 shrink-0 place-items-center overflow-hidden rounded-lg border border-line bg-sunken text-muted">
          {value && brandId ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={mediaUrl(brandId, value, 'medium')}
              alt=""
              className="size-full object-cover"
            />
          ) : (
            <ImagePlus size={26} aria-hidden />
          )}
        </div>
        {!disabled && (
          <div className="grid justify-items-start gap-2">
            <input
              ref={file}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              aria-label="Upload a photo"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void upload(f);
              }}
            />
            <Button busy={busy} onClick={() => file.current?.click()}>
              {value ? 'Upload a different photo' : 'Upload a photo'}
            </Button>
            <Button onClick={() => setLibrary(true)}>Choose from your photos</Button>
            {value && (
              <Button
                size="sm"
                variant="quiet"
                className="-ms-2.5 text-danger"
                onClick={() => onChange('')}
              >
                Remove photo
              </Button>
            )}
            <p className="text-xs text-muted">JPEG, PNG or WebP. Square photos look best.</p>
          </div>
        )}
      </div>
      <UploadProgress stage={stage} />
      {problem && (
        <Alert tone="danger" className="mt-3">
          {problem}
        </Alert>
      )}
      <LibraryPicker
        open={library}
        current={value}
        onClose={() => setLibrary(false)}
        onPick={(id) => {
          onChange(id);
          setLibrary(false);
        }}
      />
    </div>
  );
}

/** The photos already uploaded, to reuse one. */
function LibraryPicker({
  open,
  current,
  onClose,
  onPick,
}: {
  open: boolean;
  current: string;
  onClose: () => void;
  onPick: (id: string) => void;
}) {
  const { brandId } = useCatalog();
  const [page, setPage] = useState(1);
  const library = useMediaLibrary(page);
  const pictures = (library.data?.items ?? []).filter((a: MediaAsset) => a.status === 'READY');
  const total = library.data?.total ?? 0;
  const shown = (library.data?.items.length ?? 0) + (page - 1) * 24;
  return (
    <Drawer open={open} title="Choose from your photos" onClose={onClose}>
      {library.isPending && <p className="text-[13px] text-muted">Loading…</p>}
      {!library.isPending && pictures.length === 0 && (
        <p className="text-[13px] text-muted">No photos yet. Upload one instead.</p>
      )}
      <ul className="grid grid-cols-3 gap-2.5" aria-label="Your photos">
        {pictures.map((a) => (
          <li key={a.id}>
            <button
              type="button"
              onClick={() => onPick(a.id)}
              aria-label={`Use ${altOf(a) || a.filename}`}
              aria-pressed={a.id === current}
              className={cx(
                'block w-full overflow-hidden rounded-md border-2 bg-sunken',
                a.id === current ? 'border-ink' : 'border-transparent hover:border-line-strong',
              )}
            >
              {brandId && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={mediaUrl(brandId, a.id, 'thumbnail')}
                  alt=""
                  className="aspect-square w-full object-cover"
                />
              )}
            </button>
          </li>
        ))}
      </ul>
      {(page > 1 || shown < total) && (
        <div className="mt-4 flex justify-between">
          <Button size="sm" disabled={page === 1} onClick={() => setPage((p) => p - 1)}>
            Previous
          </Button>
          <Button size="sm" disabled={shown >= total} onClick={() => setPage((p) => p + 1)}>
            More photos
          </Button>
        </div>
      )}
    </Drawer>
  );
}

/* ------------------------------------------------------------------ products */

/** The chosen product with its sizes, or a search to choose one. */
function ProductField({
  item,
  card,
  disabled,
  excludeProductId,
  onChange,
}: {
  item: ItemDraft;
  card: ProductCard | undefined;
  disabled: boolean;
  excludeProductId?: string | undefined;
  onChange: (p: Partial<ItemDraft>, names?: { en: string; ar: string }) => void;
}) {
  const { brandId } = useCatalog();
  const [searching, setSearching] = useState(!item.productId);
  if (searching && !disabled) {
    return (
      <ProductSearch
        excludeProductId={excludeProductId}
        onPick={(p) => {
          onChange(
            { productId: p.id, variationId: '' },
            {
              en: nameIn(p.translations),
              ar: p.translations.find((t) => t.language === 'ar')?.name ?? '',
            },
          );
          setSearching(false);
        }}
        onCancel={item.productId ? () => setSearching(false) : undefined}
      />
    );
  }
  const photo =
    card?.variations.find((v) => v.id === item.variationId)?.imageId ?? card?.imageId ?? null;
  const price = productPrice(card, item.variationId);
  const sized = !!card && card.variations.length > 0;
  return (
    <div className="grid gap-5">
      <div className="flex items-center gap-3.5 rounded-lg border border-line p-3">
        <span className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-md bg-sunken text-muted">
          {photo && brandId ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={mediaUrl(brandId, photo, 'thumbnail')}
              alt=""
              className="size-full object-cover"
            />
          ) : (
            <ShoppingBag size={18} aria-hidden />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{card?.name ?? 'Loading…'}</span>
          <span className="tabular mt-0.5 block text-[13px] text-ink-2">
            {sized && !item.variationId ? 'Choose a size below' : (price ?? 'No price yet')}
          </span>
        </span>
        {!disabled && (
          <Button size="sm" onClick={() => setSearching(true)}>
            Change
          </Button>
        )}
      </div>
      {sized && (
        <fieldset>
          <legend className="mb-1.5 text-[13px] font-medium">Which size?</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {card.variations.map((v) => {
              const on = v.id === item.variationId;
              const each = firstPrice(v.prices);
              return (
                <label
                  key={v.id}
                  className={cx(
                    'flex cursor-pointer flex-col rounded-md border px-3 py-2 text-[13px] transition-colors has-[:focus-visible]:shadow-[0_0_0_2px_var(--focus)]',
                    on
                      ? 'border-ink bg-ink text-action-ink'
                      : 'border-line-strong hover:border-ink',
                    disabled && 'pointer-events-none opacity-60',
                  )}
                >
                  <input
                    type="radio"
                    name="variation"
                    className="sr-only"
                    checked={on}
                    disabled={disabled}
                    onChange={() => onChange({ variationId: v.id })}
                  />
                  <span className="font-medium">{v.label}</span>
                  {each && (
                    <span className={cx('tabular text-xs', on ? 'opacity-80' : 'text-muted')}>
                      {each}
                    </span>
                  )}
                </label>
              );
            })}
          </div>
        </fieldset>
      )}
      <p className="rounded-md bg-raised px-3 py-2.5 text-xs text-muted">
        Customers see this product’s own name, photo and price, in English and Arabic. Change them
        on the product itself.
      </p>
    </div>
  );
}

/** Search products by name, with their photos and prices. */
export function ProductSearch({
  excludeProductId,
  onPick,
  onCancel,
}: {
  excludeProductId?: string | undefined;
  onPick: (p: Product) => void;
  onCancel?: (() => void) | undefined;
}) {
  const { brandId, api } = useCatalog();
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 250);
    return () => clearTimeout(t);
  }, [text]);
  const found = useQuery({
    queryKey: ['catalog', brandId, 'products', 'extras-search', q],
    enabled: !!brandId,
    queryFn: () => {
      const params = new URLSearchParams({ page: '1', pageSize: '30', sort: 'name' });
      if (q) params.set('search', q);
      return api.get<{ items: Product[] }>(`products?${params}`);
    },
  });
  const rows = (found.data?.items ?? []).filter(
    (p) => p.type !== 'BUNDLE' && p.id !== excludeProductId,
  );
  return (
    <div>
      <div className="relative">
        <label htmlFor="extras-product-search" className="mb-1 block text-[13px] font-medium">
          Find a product
        </label>
        <Search
          size={14}
          aria-hidden
          className="pointer-events-none absolute start-2.5 top-[34px] text-muted"
        />
        <input
          id="extras-product-search"
          type="search"
          autoFocus
          placeholder="Search by name"
          value={text}
          onChange={(e) => setText(e.target.value)}
          className={cx(FIELD_CONTROL, 'ps-8')}
        />
      </div>
      <ul className="mt-3 max-h-[46vh] divide-y divide-line overflow-y-auto rounded-md border border-line">
        {found.isPending && <li className="px-3 py-4 text-[13px] text-muted">Loading…</li>}
        {!found.isPending && rows.length === 0 && (
          <li className="px-3 py-4 text-[13px] text-muted">No products match.</li>
        )}
        {rows.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              onClick={() => onPick(p)}
              className="flex w-full items-center gap-3 px-3 py-2 text-start hover:bg-raised"
            >
              <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-md bg-sunken text-muted">
                {p.imageId && brandId ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={mediaUrl(brandId, p.imageId, 'thumbnail')}
                    alt=""
                    className="size-full object-cover"
                  />
                ) : (
                  <ShoppingBag size={16} aria-hidden />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium">
                  {nameIn(p.translations)}
                </span>
                {p.categoryName && (
                  <span className="block truncate text-xs text-muted">{p.categoryName}</span>
                )}
              </span>
              {p.price && (
                <span className="tabular shrink-0 text-xs text-ink-2">
                  {p.price.minMinor === p.price.maxMinor
                    ? money(p.price.minMinor, p.price.currency)
                    : `from ${money(p.price.minMinor, p.price.currency)}`}
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
      {onCancel && (
        <Button variant="quiet" className="mt-2" onClick={onCancel}>
          Keep the current product
        </Button>
      )}
    </div>
  );
}

/** Small photo tiles of a set's first choices. */
export function SetThumbs({
  preview,
  total,
  size = 'md',
}: {
  preview: Array<{ label: string; mediaAssetId: string | null }>;
  total: number;
  size?: 'md' | 'sm';
}) {
  const { brandId } = useCatalog();
  const shown = preview.slice(0, 3);
  const more = total - shown.length;
  const box = size === 'sm' ? 'size-8' : 'size-10';
  return (
    <span aria-hidden className="flex shrink-0 -space-x-2 rtl:space-x-reverse">
      {shown.map((p, i) => (
        <span
          key={i}
          className={cx(
            box,
            'grid place-items-center overflow-hidden rounded-md border-2 border-surface bg-sunken text-xs font-medium text-muted',
          )}
        >
          {p.mediaAssetId && brandId ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={mediaUrl(brandId, p.mediaAssetId, 'thumbnail')}
              alt=""
              className="size-full object-cover"
            />
          ) : (
            p.label.charAt(0).toUpperCase()
          )}
        </span>
      ))}
      {more > 0 && (
        <span
          className={cx(
            box,
            'grid place-items-center rounded-md border-2 border-surface bg-sunken text-[11px] font-medium text-ink-2',
          )}
        >
          +{more}
        </span>
      )}
    </span>
  );
}
