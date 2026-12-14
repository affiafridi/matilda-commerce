'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { Gift, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Drawer, Section, SelectField } from '@/components/ui/kit';
import { Alert, Button, TextField, cx } from '@/components/ui/primitives';
import { errorMessage, useCan } from '@/lib/auth';
import {
  type Attribute,
  type Product,
  itemsOf,
  labelIn,
  nameIn,
  useCatalog,
  useDraft,
} from '@/lib/catalog';
import {
  type ApiExtrasGroup,
  type GroupDraft,
  emptyGroup,
  freshKey,
  toBodies,
  toDraft,
} from '../extras-model';
import { ChoiceGrid, SetThumbs, usePriceSlots } from '../extras-parts';
import { SaveBar, type TabProps, useSaveState } from '../product-editor';

interface ApiAddons {
  groups: Array<Omit<ApiExtrasGroup, 'id' | 'active' | 'browsable' | 'assignments'>>;
}
interface ApiBundle {
  items: Array<{ productId: string; variationId: string | null; quantity: number }>;
}

/** Products that can be an add-on or a bundle component: not bundles, not the product itself. */
export function useChoosableProducts(excludeId: string) {
  const { brandId, api } = useCatalog();
  return useQuery({
    queryKey: ['catalog', brandId, 'products', 'choosable'],
    queryFn: async () => {
      const r = await api.get<{ items: Product[] }>('products?page=1&pageSize=100');
      return r.items;
    },
    select: (items) => items.filter((p) => p.id !== excludeId && p.type !== 'BUNDLE'),
  });
}

/** Product chooser; a variable product also needs the exact variation. */
export function ProductPicker({
  label,
  products,
  productId,
  variationId,
  disabled,
  stack,
  onChange,
}: {
  /** One field above the other, for narrow places. */
  stack?: boolean;
  label: string;
  products: Product[];
  productId: string;
  variationId: string;
  disabled: boolean;
  onChange: (next: { productId: string; variationId: string; name: string }) => void;
}) {
  const { brandId, api } = useCatalog();
  const chosen = products.find((p) => p.id === productId);
  const variations = useQuery({
    queryKey: ['catalog', brandId, 'product', productId, 'variations'],
    enabled: chosen?.type === 'VARIABLE',
    queryFn: () =>
      api.get<
        Array<{
          id: string;
          sku: string;
          values: Array<{ attributeId: string; attributeValueId: string }>;
        }>
      >(`products/${productId}/variations`),
  });
  const library = useQuery({
    queryKey: ['catalog', brandId, 'attributes'],
    enabled: chosen?.type === 'VARIABLE',
    queryFn: async () =>
      itemsOf(await api.get<Attribute[] | { items: Attribute[] }>('attributes?pageSize=200')),
  });
  const describe = (v: {
    sku: string;
    values: Array<{ attributeId: string; attributeValueId: string }>;
  }) =>
    v.values
      .map((x) =>
        labelIn(
          library.data
            ?.find((a) => a.id === x.attributeId)
            ?.values.find((y) => y.id === x.attributeValueId)?.translations ?? [],
        ),
      )
      .filter(Boolean)
      .join(' / ') || v.sku;
  return (
    <div className={cx('grid gap-x-3', stack ? 'gap-y-2' : 'grid-cols-2')}>
      <SelectField
        label={label}
        disabled={disabled}
        value={productId}
        onChange={(e) => {
          const p = products.find((x) => x.id === e.target.value);
          onChange({
            productId: e.target.value,
            variationId: '',
            name: p ? nameIn(p.translations) : '',
          });
        }}
      >
        <option value="">Choose a product</option>
        {products.map((p) => (
          <option key={p.id} value={p.id}>
            {nameIn(p.translations)}
          </option>
        ))}
      </SelectField>
      {chosen?.type === 'VARIABLE' ? (
        <SelectField
          label={`Variation of ${label}`}
          disabled={disabled}
          value={variationId}
          onChange={(e) => onChange({ productId, variationId: e.target.value, name: '' })}
        >
          <option value="">Choose a variation</option>
          {variations.data?.map((v) => (
            <option key={v.id} value={v.id}>
              {describe(v)}
            </option>
          ))}
        </SelectField>
      ) : (
        <div />
      )}
    </div>
  );
}

interface SetSummary {
  id: string;
  label: string;
  itemCount: number;
  preview: Array<{ label: string; mediaAssetId: string | null }>;
}
interface ProductExtras {
  offered: Array<SetSummary & { level: string; matched: boolean }>;
  hiddenHere: string[];
  shownHere: string[];
  library: Array<SetSummary & { active: boolean; offered: boolean }>;
}

const SOURCE: Record<string, string> = {
  PRODUCT: 'Added to this product',
  COLLECTION: 'From its collection',
  CATEGORY: 'From its category',
  BRAND: 'On every product',
  BROWSE: 'Suggested on every product',
};

/** The library sets that reach this product, each with a switch, and a way to add another. */
function LibraryExtras({ product, canEdit }: { product: Product; canEdit: boolean }) {
  const { brandId, api } = useCatalog();
  const [problem, setProblem] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const loaded = useQuery({
    queryKey: ['catalog', brandId, 'product', product.id, 'extras'],
    queryFn: () => api.get<ProductExtras>(`extras/product/${product.id}`),
  });
  const change = useMutation({
    mutationFn: (next: { show: string[]; hide: string[] }) =>
      api.put(`extras/product/${product.id}`, next),
    onSuccess: async () => {
      setProblem(null);
      await loaded.refetch();
    },
    onError: (e) => setProblem(errorMessage(e)),
  });
  const data = loaded.data;
  const set = (show: string[], hide: string[]) => data && change.mutate({ show, hide });

  const rows = data
    ? [
        ...data.offered.map((o) => ({ ...o, on: true })),
        ...data.hiddenHere.flatMap((id) => {
          const l = data.library.find((x) => x.id === id);
          return l ? [{ ...l, level: 'HIDDEN', matched: false, on: false }] : [];
        }),
      ]
    : [];
  const flip = (id: string, on: boolean) => {
    if (!data) return;
    if (on)
      return set(
        data.shownHere,
        data.hiddenHere.filter((x) => x !== id),
      );
    if (data.shownHere.includes(id)) {
      return set(
        data.shownHere.filter((x) => x !== id),
        data.hiddenHere,
      );
    }
    set(data.shownHere, [...data.hiddenHere, id]);
  };
  const addable =
    data?.library.filter((l) => l.active && !l.offered && !data.hiddenHere.includes(l.id)) ?? [];

  return (
    <Section
      title="Extras from your library"
      description="Customers see these in the pop-up when they add this product. Switch one off to hide it on this product only."
      action={
        canEdit &&
        addable.length > 0 && (
          <Button size="sm" onClick={() => setAdding(true)}>
            <Plus size={14} aria-hidden /> Add a set
          </Button>
        )
      }
    >
      {problem && (
        <Alert tone="danger" className="mb-3">
          {problem}
        </Alert>
      )}
      {loaded.isError && <Alert tone="danger">{errorMessage(loaded.error)}</Alert>}
      {data && rows.length === 0 && (
        <p className="rounded-md border border-dashed border-line px-3 py-4 text-[13px] text-muted">
          No extras reach this product yet.{' '}
          <Link href="/extras" className="text-link underline-offset-2 hover:underline">
            Open Extras
          </Link>{' '}
          to make a set.
        </p>
      )}
      {rows.length > 0 && (
        <ul className="divide-y divide-line rounded-md border border-line">
          {rows.map((r) => (
            <li
              key={r.id}
              className={cx('flex items-center gap-3 px-3 py-2.5', !r.on && 'bg-raised')}
            >
              <span className={cx('flex', !r.on && 'opacity-50')}>
                <SetThumbs preview={r.preview} total={r.itemCount} size="sm" />
              </span>
              <span className="min-w-0 flex-1">
                <Link
                  href={`/extras/${r.id}`}
                  className={cx(
                    'block truncate text-[13px] font-medium underline-offset-2 hover:underline',
                    !r.on && 'text-muted',
                  )}
                >
                  {r.label}
                </Link>
                <span className="block text-xs text-muted">
                  {r.on ? (SOURCE[r.level] ?? '') : 'Hidden on this product'} · {r.itemCount}{' '}
                  {r.itemCount === 1 ? 'choice' : 'choices'}
                </span>
              </span>
              <input
                type="checkbox"
                role="switch"
                className="switch"
                aria-label={`Show ${r.label} on this product`}
                disabled={!canEdit || change.isPending}
                checked={r.on}
                onChange={(e) => flip(r.id, e.target.checked)}
              />
            </li>
          ))}
        </ul>
      )}
      <Drawer open={adding} title="Add a set to this product" onClose={() => setAdding(false)}>
        <p className="mb-3 text-[13px] text-muted">
          Only this product gets it. To show a set on many products, choose where in Extras.
        </p>
        <ul className="divide-y divide-line rounded-md border border-line">
          {addable.map((l) => (
            <li key={l.id} className="flex items-center gap-3 px-3 py-2.5">
              <SetThumbs preview={l.preview} total={l.itemCount} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium">{l.label}</span>
                <span className="block text-xs text-muted">
                  {l.itemCount} {l.itemCount === 1 ? 'choice' : 'choices'}
                </span>
              </span>
              <Button
                size="sm"
                disabled={change.isPending}
                onClick={() => {
                  if (data) set([...data.shownHere, l.id], data.hiddenHere);
                  setAdding(false);
                }}
              >
                Add
              </Button>
            </li>
          ))}
        </ul>
      </Drawer>
    </Section>
  );
}

export function AddonsTab({ product, canEdit, refresh }: TabProps) {
  return (
    <div>
      <LibraryExtras product={product} canEdit={canEdit} />
      <OwnExtras product={product} canEdit={canEdit} refresh={refresh} />
      {product.type === 'BUNDLE' && (
        <BundleComponents product={product} canEdit={canEdit} refresh={refresh} />
      )}
    </div>
  );
}

/** A product's own extras: sets that belong to it alone, edited with the same cards. */
function OwnExtras({ product, canEdit, refresh }: TabProps) {
  const { brandId, api } = useCatalog();
  const canPrice = useCan('pricing.edit');
  const state = useSaveState();
  const slots = usePriceSlots(product.marketIds);
  const loaded = useQuery({
    queryKey: ['catalog', brandId, 'product', product.id, 'addons'],
    queryFn: () => api.get<ApiAddons>(`products/${product.id}/addons`),
  });
  const [groups, setGroups] = useDraft<GroupDraft[]>(
    loaded.data ? String(loaded.dataUpdatedAt) : null,
    () =>
      (loaded.data?.groups ?? []).map((g) =>
        toDraft({ ...g, id: '', active: true, browsable: false, assignments: [] }),
      ),
    [],
  );
  const patch = (i: number, p: Partial<GroupDraft>) =>
    setGroups((g) => g.map((x, n) => (n === i ? { ...x, ...p } : x)));
  const had = (loaded.data?.groups.length ?? 0) > 0;

  const save = useMutation({
    mutationFn: () => {
      const taken = new Set(groups.flatMap((g) => (g.key ? [g.key] : [])));
      const body = groups.map((g, i) => {
        let built;
        try {
          built = toBodies(g, i).group;
        } catch (e) {
          throw new Error(`${g.en.trim() || `Set ${i + 1}`}: ${(e as Error).message}`);
        }
        const { active: _a, browsable: _b, ...rest } = built;
        return { ...rest, key: g.key || freshKey(g.en, taken, `set-${i + 1}`) };
      });
      return api.put(`products/${product.id}/addons`, { groups: body });
    },
    onSuccess: async () => {
      state.ok();
      await loaded.refetch();
      await refresh();
    },
    onError: state.fail,
  });

  if (loaded.isError) return <Alert tone="danger">{errorMessage(loaded.error)}</Alert>;

  const blank = (): GroupDraft => ({ ...emptyGroup(), assignments: [] });

  return (
    <Section
      title="Only for this product"
      description="Extras no other product offers, like a vase made for this bouquet."
      action={
        canEdit &&
        groups.length > 0 && (
          <Button size="sm" onClick={() => setGroups((g) => [...g, blank()])}>
            <Plus size={14} aria-hidden /> Add another set
          </Button>
        )
      }
    >
      {!canPrice && (
        <Alert tone="info" className="mb-3">
          Changing prices needs the permission to edit prices.
        </Alert>
      )}
      {groups.length === 0 && (
        <div className="grid justify-items-center gap-2 rounded-md border border-dashed border-line px-4 py-8 text-center">
          <span className="grid size-10 place-items-center rounded-full bg-sunken text-ink-2">
            <Gift size={18} aria-hidden />
          </span>
          <p className="max-w-[44ch] text-[13px] text-muted">
            Most extras are shared, so they live in the library above. Add one here only if it
            belongs to this product alone.
          </p>
          {canEdit && (
            <Button className="mt-1" onClick={() => setGroups([blank()])}>
              Add extras just for this product
            </Button>
          )}
        </div>
      )}
      <div className="grid gap-4">
        {groups.map((g, i) => (
          <div key={i} className="rounded-lg border border-line">
            <div className="border-b border-line bg-raised p-3">
              <div className="grid gap-3 sm:grid-cols-2 [&>*]:!mt-0">
                <TextField
                  label="Heading customers see"
                  placeholder="Add a vase"
                  disabled={!canEdit}
                  value={g.en}
                  onChange={(e) => patch(i, { en: e.target.value })}
                />
                <TextField
                  label="Heading in Arabic"
                  dir="rtl"
                  lang="ar"
                  disabled={!canEdit}
                  value={g.ar}
                  onChange={(e) => patch(i, { ar: e.target.value })}
                />
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 text-[13px]">
                  <input
                    type="checkbox"
                    role="switch"
                    className="switch"
                    disabled={!canEdit}
                    checked={g.required}
                    onChange={(e) =>
                      patch(i, {
                        required: e.target.checked,
                        minSelect: e.target.checked ? '1' : '0',
                      })
                    }
                  />
                  <span>
                    Customers must choose one
                    <span className="block text-xs text-muted">
                      {g.required
                        ? 'The product cannot go in the cart without it.'
                        : 'Optional: customers can skip it.'}
                    </span>
                  </span>
                </label>
                {canEdit && (
                  <Button
                    size="sm"
                    variant="quiet"
                    className="ms-auto text-danger"
                    onClick={() => setGroups((x) => x.filter((_, n) => n !== i))}
                  >
                    <Trash2 size={14} aria-hidden /> Remove set
                  </Button>
                )}
              </div>
            </div>
            <div className="p-3">
              <ChoiceGrid
                items={g.items}
                onChange={(items) => patch(i, { items })}
                slots={slots}
                canEdit={canEdit}
                canPrice={canPrice}
                excludeProductId={product.id}
              />
            </div>
          </div>
        ))}
      </div>
      {canEdit && (groups.length > 0 || had) && (
        <SaveBar
          state={state}
          busy={save.isPending}
          onSave={() => save.mutate()}
          label="Save these extras"
        />
      )}
    </Section>
  );
}

interface ComponentDraft {
  productId: string;
  variationId: string;
  quantity: string;
}

function BundleComponents({ product, canEdit, refresh }: TabProps) {
  const { brandId, api } = useCatalog();
  const state = useSaveState();
  const products = useChoosableProducts(product.id);
  const loaded = useQuery({
    queryKey: ['catalog', brandId, 'product', product.id, 'bundle'],
    queryFn: () => api.get<ApiBundle>(`products/${product.id}/bundle`),
  });
  const [rows, setRows] = useDraft<ComponentDraft[]>(
    loaded.data ? String(loaded.dataUpdatedAt) : null,
    () =>
      (loaded.data?.items ?? []).map((i) => ({
        productId: i.productId,
        variationId: i.variationId ?? '',
        quantity: String(i.quantity),
      })),
    [],
  );

  const save = useMutation({
    mutationFn: () =>
      api.put(`products/${product.id}/bundle`, {
        items: rows.map((r, i) => {
          const quantity = Number(r.quantity);
          if (!r.productId) throw new Error(`Choose the product of component ${i + 1}.`);
          if (!Number.isInteger(quantity) || quantity < 1) {
            throw new Error(`The quantity of component ${i + 1} must be a whole number from 1.`);
          }
          return {
            productId: r.productId,
            ...(r.variationId && { variationId: r.variationId }),
            quantity,
            sortOrder: i,
          };
        }),
      }),
    onSuccess: async () => {
      state.ok();
      await loaded.refetch();
      await refresh();
    },
    onError: state.fail,
  });

  return (
    <section aria-labelledby="bundle-title" className="mt-10 border-t border-line pt-5">
      <h2 id="bundle-title" className="text-[13px] font-semibold">
        Bundle components
      </h2>
      <p className="mt-1 text-xs text-muted">
        The products sold together. The bundle has its own fixed price per market (Pricing tab); a
        bundle needs at least one component to be published.
      </p>
      {rows.length === 0 && <p className="mt-3 text-[13px] text-muted">No components yet.</p>}
      {rows.map((r, i) => (
        <div key={i} className="mt-3 rounded-md border border-line p-3">
          <ProductPicker
            label={`Component ${i + 1}`}
            products={products.data ?? []}
            productId={r.productId}
            variationId={r.variationId}
            disabled={!canEdit}
            onChange={(next) =>
              setRows((x) =>
                x.map((y, n) =>
                  n === i ? { ...y, productId: next.productId, variationId: next.variationId } : y,
                ),
              )
            }
          />
          <TextField
            label={`Quantity of component ${i + 1}`}
            inputMode="numeric"
            disabled={!canEdit}
            value={r.quantity}
            onChange={(e) =>
              setRows((x) => x.map((y, n) => (n === i ? { ...y, quantity: e.target.value } : y)))
            }
          />
          {canEdit && (
            <Button className="mt-3" onClick={() => setRows((x) => x.filter((_, n) => n !== i))}>
              Remove component {i + 1}
            </Button>
          )}
        </div>
      ))}
      {canEdit && (
        <Button
          className="mt-4"
          onClick={() => setRows((x) => [...x, { productId: '', variationId: '', quantity: '1' }])}
        >
          Add component
        </Button>
      )}
      {canEdit && (
        <SaveBar
          state={state}
          busy={save.isPending}
          onSave={() => save.mutate()}
          label="Save components"
        />
      )}
    </section>
  );
}
