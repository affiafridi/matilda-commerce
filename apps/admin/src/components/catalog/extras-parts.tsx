'use client';

/*
 * The pieces both extras editors share: the library set editor and a product's own add-ons.
 * Choices are shown the way the shop shows them, as photo cards; everything about one choice is
 * edited in one panel, in plain words.
 */

import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  Gift,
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

/** Choices as photo cards, in the order customers see them, plus a tile to add one. */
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
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const [dialogKey, setDialogKey] = useState(0);
  const cards = useProductCards(items.map((i) => (i.kind === 'PRODUCT' ? i.productId : '')));
  const open = (n: number | 'new') => {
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
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
        {items.map((it, n) => {
          const card = it.kind === 'PRODUCT' ? cards.get(it.productId) : undefined;
          const variation = card?.variations.find((v) => v.id === it.variationId);
          const photo =
            it.kind === 'PRODUCT' ? (variation?.imageId ?? card?.imageId) : it.mediaAssetId;
          const slot = slots[0];
          const own = slot ? it.charges[slot.k] : '';
          const price =
            it.kind === 'PRODUCT'
              ? productPrice(card, it.variationId)
              : own && slot
                ? `${slot.currency} ${own}`
                : null;
          const name = it.en || card?.name || 'Untitled';
          return (
            <li key={n} className="group relative">
              <button
                type="button"
                onClick={() => open(n)}
                aria-label={`${canEdit ? 'Edit' : 'View'} ${name}`}
                className="block w-full overflow-hidden rounded-lg border border-line bg-surface text-start transition-colors hover:border-line-strong focus-visible:border-focus focus-visible:shadow-[0_0_0_1px_var(--focus)] focus-visible:outline-none"
              >
                <span className="relative block aspect-square bg-sunken">
                  {photo && brandId ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={mediaUrl(brandId, photo, 'medium')}
                      alt=""
                      className="size-full object-cover"
                    />
                  ) : (
                    <span className="grid size-full place-items-center text-muted">
                      <span className="grid justify-items-center gap-1 text-xs">
                        <ImagePlus size={22} aria-hidden />
                        {it.kind === 'INLINE' && canEdit && 'Add a photo'}
                      </span>
                    </span>
                  )}
                  {it.kind === 'PRODUCT' && (
                    <span className="absolute start-2 top-2 rounded-sm bg-surface/95 px-1.5 py-0.5 text-[11px] font-medium text-ink-2 shadow-sm">
                      Your product
                    </span>
                  )}
                </span>
                <span className="block px-3 pb-3 pt-2.5">
                  <span className="line-clamp-2 text-[13px] font-medium leading-snug text-ink">
                    {name}
                  </span>
                  <span className="mt-0.5 block text-xs">
                    {price ? (
                      <span className="tabular text-ink-2">
                        {it.kind === 'PRODUCT' ? price : `+ ${price}`}
                      </span>
                    ) : (
                      <span className="text-warn">
                        {it.kind === 'PRODUCT' ? 'The product has no price' : 'No price yet'}
                      </span>
                    )}
                    {variation && <span className="text-muted"> · {variation.label}</span>}
                  </span>
                </span>
              </button>
              {canEdit && items.length > 1 && (
                <span className="absolute end-2 top-2 flex gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                  {n > 0 && (
                    <OrderButton label={`Move ${name} earlier`} onClick={() => move(n, -1)}>
                      <ChevronLeft size={14} aria-hidden className="rtl:rotate-180" />
                    </OrderButton>
                  )}
                  {n < items.length - 1 && (
                    <OrderButton label={`Move ${name} later`} onClick={() => move(n, 1)}>
                      <ChevronRight size={14} aria-hidden className="rtl:rotate-180" />
                    </OrderButton>
                  )}
                </span>
              )}
            </li>
          );
        })}
        {canEdit && (
          <li>
            <button
              type="button"
              onClick={() => open('new')}
              className="grid aspect-square w-full place-items-center rounded-lg border border-dashed border-line-strong text-ink-2 transition-colors hover:border-ink hover:bg-raised hover:text-ink"
            >
              <span className="grid justify-items-center gap-2 text-[13px] font-medium">
                <span className="grid size-10 place-items-center rounded-full bg-sunken">
                  <Plus size={18} aria-hidden />
                </span>
                Add a choice
              </span>
            </button>
          </li>
        )}
      </ul>
      {items.length === 0 && !canEdit && <p className="text-[13px] text-muted">No choices yet.</p>}
      <ChoiceDialog
        key={dialogKey}
        open={editing !== null}
        initial={typeof editing === 'number' ? (items[editing] ?? null) : null}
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
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="grid size-7 place-items-center rounded-md border border-line bg-surface text-ink-2 shadow-sm hover:text-ink"
    >
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------ one choice */

/** Add or change one choice: its photo, name, price and limit. */
function ChoiceDialog({
  open,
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
  const isNew = initial === null;

  const done = () => {
    if (!d) return;
    if (d.kind === 'PRODUCT') {
      if (!d.productId) return setProblem('Choose the product.');
      if (card && card.variations.length > 0 && !d.variationId) {
        return setProblem('Choose which size or option of the product.');
      }
    }
    if (!d.en.trim()) return setProblem('Give the choice a name.');
    if (d.kind === 'INLINE' && canPrice && !slots.some((s) => d.charges[s.k]?.trim())) {
      return setProblem('Enter the price.');
    }
    onSave({ ...d, en: d.en.trim(), ar: d.ar.trim() });
  };

  const title = !d
    ? 'Add a choice'
    : isNew
      ? d.kind === 'PRODUCT'
        ? 'Add one of your products'
        : 'Add a new choice'
      : d.en || 'Choice';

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
      {!d ? (
        <div className="grid gap-3">
          <p className="text-[13px] text-muted">What would you like to offer?</p>
          <KindCard
            icon={<Gift size={20} aria-hidden />}
            title="Something new"
            text="Balloons, a card, chocolates. You add its photo and price here."
            onClick={() => setD(emptyItem('INLINE'))}
          />
          <KindCard
            icon={<ShoppingBag size={20} aria-hidden />}
            title="One of your products"
            text="A product from your shop, sold as an extra at its own price and photo."
            onClick={() => setD(emptyItem('PRODUCT'))}
          />
        </div>
      ) : (
        <div className="grid gap-5">
          {problem && <Alert tone="danger">{problem}</Alert>}
          {d.kind === 'INLINE' ? (
            <PhotoField
              value={d.mediaAssetId}
              alt={d.en}
              disabled={!canEdit}
              onChange={(mediaAssetId) => set({ mediaAssetId })}
            />
          ) : (
            <ProductField
              item={d}
              card={card}
              disabled={!canEdit}
              excludeProductId={excludeProductId}
              onChange={(p, autoName) =>
                setD((x) => {
                  if (!x) return x;
                  const follows = !x.en || x.en === autoNameOf(cards.get(x.productId));
                  return { ...x, ...p, ...(follows && autoName ? { en: autoName } : {}) };
                })
              }
            />
          )}

          <div className="grid gap-4 [&>*]:!mt-0">
            <TextField
              label="Name customers see"
              placeholder={d.kind === 'PRODUCT' ? 'Usually the product’s name' : 'Gold balloons'}
              disabled={!canEdit}
              value={d.en}
              onChange={(e) => set({ en: e.target.value })}
            />
            <TextField
              label="Name in Arabic (optional)"
              dir="rtl"
              disabled={!canEdit}
              value={d.ar}
              onChange={(e) => set({ ar: e.target.value })}
            />
          </div>

          {d.kind === 'INLINE' && (
            <div className="grid gap-4 sm:grid-cols-2">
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
              <p className="text-xs text-muted sm:col-span-2">
                {canPrice
                  ? 'Added to the price of the item it goes with. VAT included.'
                  : 'Changing prices needs the permission to edit prices.'}
              </p>
            </div>
          )}

          <Stepper
            label="Most a customer can add"
            help="For example 3, if someone may want three balloons."
            disabled={!canEdit}
            value={d.maxQuantity}
            onChange={(maxQuantity) => set({ maxQuantity })}
          />
        </div>
      )}
    </Drawer>
  );
}

const autoNameOf = (card: ProductCard | undefined) => card?.name ?? '';

function KindCard({
  icon,
  title,
  text,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  text: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-start gap-3.5 rounded-lg border border-line p-4 text-start transition-colors hover:border-ink hover:bg-raised"
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-sunken text-ink-2">
        {icon}
      </span>
      <span>
        <span className="block text-sm font-semibold">{title}</span>
        <span className="mt-0.5 block text-[13px] text-muted">{text}</span>
      </span>
    </button>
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
  const { brandId, api } = useCatalog();
  const queryClient = useQueryClient();
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [library, setLibrary] = useState(false);

  const upload = async (f: File) => {
    setBusy(true);
    setProblem(null);
    try {
      const form = new FormData();
      form.append('file', f);
      form.append('altText', alt.trim() || f.name.replace(/\.[a-z0-9]+$/i, ''));
      // The same photo uploaded twice reuses the one already in the library.
      form.append('reuse', 'true');
      const asset = await api.post<MediaAsset>('media', form);
      await queryClient.invalidateQueries({ queryKey: ['catalog', brandId, 'media'] });
      onChange(asset.id);
    } catch (e) {
      setProblem(errorMessage(e, 'The photo could not be uploaded.'));
    } finally {
      setBusy(false);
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
  onChange: (p: Partial<ItemDraft>, autoName: string) => void;
}) {
  const { brandId } = useCatalog();
  const [searching, setSearching] = useState(!item.productId);
  if (searching && !disabled) {
    return (
      <ProductSearch
        excludeProductId={excludeProductId}
        onPick={(p) => {
          onChange({ productId: p.id, variationId: '' }, nameIn(p.translations));
          setSearching(false);
        }}
        onCancel={item.productId ? () => setSearching(false) : undefined}
      />
    );
  }
  const photo =
    card?.variations.find((v) => v.id === item.variationId)?.imageId ?? card?.imageId ?? null;
  return (
    <div className="grid gap-4">
      <div className="flex items-center gap-3 rounded-lg border border-line p-3">
        <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-md bg-sunken text-muted">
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
          <span className="block text-xs text-muted">
            Sold at the product’s own price, with its photo
          </span>
        </span>
        {!disabled && (
          <Button size="sm" onClick={() => setSearching(true)}>
            Change
          </Button>
        )}
      </div>
      {card && card.variations.length > 0 && (
        <fieldset>
          <legend className="mb-1.5 text-[13px] font-medium">Which one?</legend>
          <div className="flex flex-wrap gap-2">
            {card.variations.map((v) => {
              const on = v.id === item.variationId;
              const price = firstPrice(v.prices);
              return (
                <label
                  key={v.id}
                  className={cx(
                    'cursor-pointer rounded-md border px-3 py-2 text-[13px] transition-colors has-[:focus-visible]:shadow-[0_0_0_2px_var(--focus)]',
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
                    onChange={() => onChange({ variationId: v.id }, card.name)}
                  />
                  <span className="font-medium">{v.label}</span>
                  {price && (
                    <span className={cx('ms-1.5 tabular', on ? 'opacity-80' : 'text-muted')}>
                      {price}
                    </span>
                  )}
                </label>
              );
            })}
          </div>
        </fieldset>
      )}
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
