'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Image as ImageIcon } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  BulkBar,
  DataTable,
  FilterBar,
  PageHeader,
  Pager,
  SearchBox,
  SelectField,
  StatusTag,
  ViewTabs,
} from '@/components/ui/kit';
import { FilterMenu } from '@/components/ui/filters';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { errorMessage, useCan } from '@/lib/auth';
import {
  type Attribute,
  NeedsBrand,
  type Taxon,
  fromMinor,
  itemsOf,
  labelIn,
  mediaUrl,
  type Product,
  type ProductType,
  nameIn,
  useCatalog,
  visibilityLabel,
} from '@/lib/catalog';

const PAGE_SIZE = 25;
const TYPES = [
  { id: 'SIMPLE', label: 'Simple' },
  { id: 'VARIABLE', label: 'With variations' },
  { id: 'BUNDLE', label: 'Bundle' },
];

/** "AED 214 – 682": whole amounts without decimals, as the list in the design shows them. */
function priceRange(price: NonNullable<Product['price']>): string {
  const show = (minor: number) => fromMinor(minor, price.currency).replace(/\.0+$/, '');
  const from = show(price.minMinor);
  const to = show(price.maxMinor);
  return `${price.currency} ${from === to ? from : `${from} – ${to}`}`;
}

const NO_FILTERS = { search: '', categoryId: '', valueId: '', collectionId: '', type: '' };

export function ProductsScreen() {
  const { brandId, ready, api } = useCatalog();
  const canCreate = useCan('products.create');
  const canPublish = useCan('products.publish');
  const router = useRouter();
  const queryClient = useQueryClient();
  const [view, setView] = useState('all');
  const [filters, setFilters] = useState(NO_FILTERS);
  const [sort, setSort] = useState('name');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [problem, setProblem] = useState<string | null>(null);
  const reset = () => {
    setPage(1);
    setSelected(new Set());
  };
  const set = (patch: Partial<typeof NO_FILTERS>) => {
    setFilters((f) => ({ ...f, ...patch }));
    reset();
  };

  const list = useQuery({
    queryKey: ['catalog', brandId, 'products', { view, filters, sort, page }],
    enabled: !!brandId,
    queryFn: () => {
      const q = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
      for (const [k, v] of Object.entries(filters)) if (v) q.set(k, v);
      if (view === 'noPrice') q.set('noPrice', 'true');
      else if (view !== 'all') q.set('status', view);
      if (sort === 'name') q.set('sort', 'name');
      return api.get<{
        items: Product[];
        total: number;
        counts?: { all: number; published: number; draft: number; noPrice: number };
      }>(`products?${q}`);
    },
  });
  const taxon = (kind: 'categories' | 'collections') => ({
    queryKey: ['catalog', brandId, kind, 'filter'],
    enabled: !!brandId,
    queryFn: async () =>
      itemsOf(await api.get<Taxon[] | { items: Taxon[] }>(`${kind}?pageSize=100`)),
  });
  const categories = useQuery(taxon('categories'));
  const collections = useQuery(taxon('collections'));
  const attributes = useQuery({
    queryKey: ['catalog', brandId, 'attributes'],
    enabled: !!brandId,
    queryFn: async () =>
      itemsOf(await api.get<Attribute[] | { items: Attribute[] }>('attributes?pageSize=200')),
  });
  const colourOptions = (attributes.data ?? [])
    .flatMap((x) => x.values)
    .filter((v) => v.colorHex)
    .map((v) => ({ id: v.id, label: labelIn(v.translations) }));
  const named = (rows: Taxon[] | undefined) =>
    (rows ?? []).map((t) => ({ id: t.id, label: nameIn(t.translations) }));

  const bulk = useMutation({
    mutationFn: async (action: 'publish' | 'unpublish' | 'archive') => {
      // One call each, so every product is checked and audited by the server on its own.
      let failed = 0;
      for (const id of selected) {
        await api.post(`products/${id}/${action}`).catch(() => (failed += 1));
      }
      return failed;
    },
    onSuccess: async (failed) => {
      setProblem(
        failed
          ? `${failed} of ${selected.size} could not be changed. Open them to see why (a price or market may be missing).`
          : null,
      );
      setSelected(new Set());
      await queryClient.invalidateQueries({ queryKey: ['catalog', brandId] });
    },
  });

  const counts = list.data?.counts;
  const views = [
    { id: 'all', label: 'All', count: counts?.all },
    { id: 'PUBLISHED', label: 'Published', count: counts?.published },
    { id: 'DRAFT', label: 'Drafts', count: counts?.draft },
    { id: 'noPrice', label: 'Needs attention', count: counts?.noPrice },
    { id: 'ARCHIVED', label: 'Archived' },
  ];

  return (
    <>
      <PageHeader
        title="Products"
        actions={
          canCreate &&
          brandId && (
            <Link
              href="/products/new"
              className="inline-flex h-9 items-center rounded-md border border-action bg-action px-3.5 text-sm font-medium text-action-ink hover:bg-action-hover"
            >
              Add product
            </Link>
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
            caption="Products"
            toolbar={
              <>
                <ViewTabs
                  label="Product views"
                  views={views}
                  value={view}
                  onChange={(v) => {
                    setView(v);
                    reset();
                  }}
                />
                <FilterBar>
                  <SearchBox
                    label="Search products"
                    placeholder="Name or SKU"
                    onSearch={(v) => v !== filters.search && set({ search: v })}
                  />
                  <FilterMenu
                    label="Category"
                    value={filters.categoryId}
                    options={named(categories.data)}
                    onChange={(categoryId) => set({ categoryId })}
                  />
                  <FilterMenu
                    label="Colour"
                    value={filters.valueId}
                    options={colourOptions}
                    onChange={(valueId) => set({ valueId })}
                  />
                  <FilterMenu
                    label="Collection"
                    value={filters.collectionId}
                    options={named(collections.data)}
                    onChange={(collectionId) => set({ collectionId })}
                  />
                  <FilterMenu
                    label="Type"
                    value={filters.type}
                    options={TYPES}
                    onChange={(type) => set({ type })}
                  />
                  <label className="ms-auto flex items-center gap-1 text-[13px] font-medium">
                    Sort:
                    <select
                      value={sort}
                      onChange={(e) => {
                        setSort(e.target.value);
                        reset();
                      }}
                      className="rounded-sm bg-transparent py-1"
                    >
                      <option value="name">Name A–Z</option>
                      <option value="newest">Newest</option>
                    </select>
                  </label>
                </FilterBar>
              </>
            }
            footer={
              <div className="px-3">
                <Pager
                  page={page}
                  pageSize={PAGE_SIZE}
                  total={list.data?.total ?? 0}
                  onPage={setPage}
                />
              </div>
            }
            selection={
              canPublish
                ? { selected, onChange: setSelected, label: (x: Product) => nameIn(x.translations) }
                : undefined
            }
            onRowClick={(x) => router.push(`/products/${x.id}`)}
            rows={list.data?.items}
            rowKey={(x) => x.id}
            loading={list.isPending}
            error={list.isError ? errorMessage(list.error, 'We could not load products.') : null}
            onRetry={() => void list.refetch()}
            empty="No products match."
            columns={[
              {
                id: 'name',
                header: 'Product',
                cell: (x) => (
                  <span className="flex items-center gap-3">
                    {x.imageId ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={mediaUrl(brandId, x.imageId, 'thumbnail')}
                        alt=""
                        className="size-9 shrink-0 rounded-md border border-line object-cover"
                      />
                    ) : (
                      <span className="grid size-9 shrink-0 place-items-center rounded-md border border-line bg-sunken text-muted">
                        <ImageIcon size={14} aria-hidden />
                      </span>
                    )}
                    <Link href={`/products/${x.id}`} className="font-medium hover:underline">
                      {nameIn(x.translations) || 'Untitled'}
                    </Link>
                  </span>
                ),
              },
              {
                id: 'status',
                header: 'Status',
                cell: (x) => <StatusTag value={x.status} label={visibilityLabel[x.visibility]} />,
              },
              {
                id: 'sizes',
                header: 'Sizes',
                className: 'whitespace-nowrap text-muted',
                cell: (x) =>
                  x.type === 'VARIABLE'
                    ? `${x.variationCount ?? 0} ${x.variationCount === 1 ? 'size' : 'sizes'}`
                    : x.type === 'BUNDLE'
                      ? 'Bundle'
                      : '1 piece',
              },
              {
                id: 'colours',
                header: 'Colours',
                cell: (x) =>
                  x.colours?.length ? (
                    <span className="flex">
                      <span className="sr-only">{x.colours.map((c) => c.key).join(', ')}</span>
                      {x.colours.map((c) => (
                        <span
                          key={c.key}
                          aria-hidden
                          title={c.key}
                          className="-me-1 size-3.5 rounded-full border border-line-strong"
                          style={{ background: c.hex }}
                        />
                      ))}
                    </span>
                  ) : (
                    <span className="text-muted">—</span>
                  ),
              },
              {
                id: 'category',
                header: 'Category',
                className: 'text-muted',
                cell: (x) => x.categoryName ?? '—',
              },
              {
                id: 'price',
                header: 'Price',
                className: 'text-end whitespace-nowrap',
                cell: (x) =>
                  x.price ? priceRange(x.price) : <StatusTag value="PENDING" label="No price" />,
              },
            ]}
          />
          <BulkBar count={selected.size} noun="products" onClear={() => setSelected(new Set())}>
            <Button size="sm" busy={bulk.isPending} onClick={() => bulk.mutate('publish')}>
              Publish
            </Button>
            <Button size="sm" onClick={() => bulk.mutate('unpublish')}>
              Move to draft
            </Button>
            <Button size="sm" onClick={() => bulk.mutate('archive')}>
              Archive
            </Button>
          </BulkBar>
        </>
      )}
    </>
  );
}

export function NewProductScreen() {
  const { brandId, ready, api } = useCatalog();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [type, setType] = useState<ProductType>('SIMPLE');
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [error, setError] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: () => {
      if (!name.trim()) throw new Error('Enter the English name.');
      return api.post<Product>('products', {
        type,
        ...(type !== 'VARIABLE' && sku.trim() && { sku: sku.trim() }),
        translations: [{ language: 'en', name: name.trim() }],
      });
    },
    onSuccess: async (p) => {
      await queryClient.invalidateQueries({ queryKey: ['catalog', brandId, 'products'] });
      router.push(`/products/${p.id}`);
    },
    onError: (e) => setError(e instanceof Error && !('status' in e) ? e.message : errorMessage(e)),
  });

  return (
    <>
      <PageHeader
        title="New product"
        crumbs={[{ label: 'Products', href: '/products' }, { label: 'New' }]}
      />
      {!brandId ? (
        <NeedsBrand ready={ready} />
      ) : (
        <form
          noValidate
          className="max-w-xl rounded-md border border-line bg-surface p-5"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            create.mutate();
          }}
        >
          {error && (
            <Alert tone="danger" className="mb-4">
              {error}
            </Alert>
          )}
          <SelectField
            label="Type"
            value={type}
            onChange={(e) => setType(e.target.value as ProductType)}
            help="The type cannot be changed once variations, prices or components exist."
          >
            <option value="SIMPLE">Simple: one item, one price</option>
            <option value="VARIABLE">With variations: sizes, colours and so on</option>
            <option value="BUNDLE">Bundle: several products sold together</option>
          </SelectField>
          <TextField
            label="Name (English)"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          {type !== 'VARIABLE' && (
            <TextField
              label="SKU (optional)"
              help="Stock keeping code. Leave empty to add it later."
              value={sku}
              onChange={(e) => setSku(e.target.value)}
            />
          )}
          <p className="mt-4 text-xs text-muted">
            The product is created as a draft. You can add content, prices and pictures before
            publishing.
          </p>
          <div className="mt-5 flex gap-2">
            <Button type="submit" variant="primary" busy={create.isPending}>
              Create product
            </Button>
            <Link
              href="/products"
              className="inline-flex h-9 items-center rounded-md border border-line-strong bg-surface px-3.5 text-sm font-medium hover:bg-sunken"
            >
              Cancel
            </Link>
          </div>
        </form>
      )}
    </>
  );
}
