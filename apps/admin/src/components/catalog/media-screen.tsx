'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Upload } from 'lucide-react';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { toggled } from '@/components/ui/expander';
import {
  BulkBar,
  Drawer,
  FilterBar,
  PageHeader,
  Pager,
  SearchBox,
  StatusTag,
  ViewTabs,
} from '@/components/ui/kit';
import { Alert, Button, TextField, cx } from '@/components/ui/primitives';
import { errorMessage } from '@/lib/auth';
import { type MediaAsset, NeedsBrand, mediaUrl, useCatalog } from '@/lib/catalog';
import { type UploadStage, UploadProgress, useSendPicture } from './picture-upload';

const PAGE_SIZE = 40;

export function useMediaLibrary(page: number) {
  const { brandId, api } = useCatalog();
  return useQuery({
    queryKey: ['catalog', brandId, 'media', page],
    enabled: !!brandId,
    queryFn: () =>
      api.get<{ total: number; items: MediaAsset[] }>(
        `media?limit=${PAGE_SIZE}&offset=${(page - 1) * PAGE_SIZE}`,
      ),
  });
}

export const altOf = (a: MediaAsset, lang = 'en') =>
  a.alt.find((t) => t.language === lang)?.altText ?? '';

/** Uploads one picture with its English alt text. Shared by the library and the product gallery. */
export function UploadForm({ onUploaded }: { onUploaded?: (asset: MediaAsset) => void }) {
  const { brandId } = useCatalog();
  const send = useSendPicture();
  const [stage, setStage] = useState<UploadStage | null>(null);
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [alt, setAlt] = useState('');
  const [error, setError] = useState<string | null>(null);

  const upload = useMutation({
    mutationFn: () => {
      if (!file) throw new Error('Choose a picture first.');
      return send(file, alt.trim() ? { altText: alt.trim() } : {}, setStage);
    },
    onSettled: () => setStage(null),
    onSuccess: async (asset) => {
      setFile(null);
      setAlt('');
      setError(null);
      if (input.current) input.current.value = '';
      await queryClient.invalidateQueries({ queryKey: ['catalog', brandId, 'media'] });
      onUploaded?.(asset);
    },
    onError: (e) => setError(e instanceof Error && !('status' in e) ? e.message : errorMessage(e)),
  });

  return (
    <form
      noValidate
      className="mb-6 rounded-md border border-line bg-surface p-4"
      onSubmit={(e) => {
        e.preventDefault();
        upload.mutate();
      }}
    >
      <h2 className="text-[13px] font-semibold">Upload a picture</h2>
      <p className="mt-1 text-xs text-muted">
        JPEG, PNG or WebP. Large photos are made smaller before they are sent, location and other
        hidden data are removed, and every size the shop needs is made automatically.
      </p>
      {error && (
        <Alert tone="danger" className="mt-3">
          {error}
        </Alert>
      )}
      <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div>
          <label htmlFor="media-file" className="mb-1 block text-[13px] font-medium">
            Picture file
          </label>
          <input
            ref={input}
            id="media-file"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="block w-full text-[13px]"
          />
        </div>
        <TextField
          label="Alt text (English)"
          help="Describes the picture for people who cannot see it. Needed before it can be used on a product."
          value={alt}
          onChange={(e) => setAlt(e.target.value)}
        />
        <Button type="submit" variant="primary" busy={upload.isPending}>
          Upload
        </Button>
      </div>
      <UploadProgress stage={stage} />
    </form>
  );
}

const ACCEPT = 'image/jpeg,image/png,image/webp';
type MediaFilter = 'all' | 'noAlt' | 'noProduct';

export function MediaScreen() {
  const { brandId, ready, api } = useCatalog();
  const queryClient = useQueryClient();
  const picker = useRef<HTMLInputElement>(null);
  const [filter, setFilter] = useState<MediaFilter>('all');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [openId, setOpenId] = useState<string | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [batch, setBatch] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const reset = () => {
    setPage(1);
    setSelected(new Set());
  };

  const library = useQuery({
    queryKey: ['catalog', brandId, 'media', { page, filter, search, sort }],
    enabled: !!brandId,
    queryFn: () => {
      const q = new URLSearchParams({
        limit: String(PAGE_SIZE),
        offset: String((page - 1) * PAGE_SIZE),
        filter,
        sort,
      });
      if (search) q.set('search', search);
      return api.get<{
        total: number;
        counts?: { all: number; noAlt: number; noProduct: number };
        items: MediaAsset[];
      }>(`media?${q}`);
    },
  });
  const items = library.data?.items ?? [];
  const counts = library.data?.counts;
  const index = items.findIndex((a) => a.id === openId);

  const choose = (list: FileList | null) => {
    if (!list?.length) return;
    setFiles([...list]);
    setBatch((b) => b + 1);
  };

  const removeSelected = useMutation({
    mutationFn: async () => {
      let failed = 0;
      for (const id of selected) {
        await api.del(`media/${id}`).catch(() => (failed += 1));
      }
      return failed;
    },
    onSuccess: async (failed) => {
      setProblem(failed ? `${failed} of ${selected.size} are in use and were kept.` : null);
      setSelected(new Set());
      setConfirmDelete(false);
      await queryClient.invalidateQueries({ queryKey: ['catalog', brandId, 'media'] });
    },
  });

  return (
    // The whole page takes dropped files; the button does the same for keyboard users.
    <div
      className="min-h-[60dvh]"
      onDragOver={(e) => {
        if (!brandId || !e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        choose(e.dataTransfer.files);
      }}
    >
      <PageHeader
        title="Media library"
        actions={
          brandId && (
            <Button variant="primary" onClick={() => picker.current?.click()}>
              <Upload size={15} aria-hidden />
              Upload pictures
            </Button>
          )
        }
      />
      <input
        ref={picker}
        type="file"
        multiple
        accept={ACCEPT}
        aria-label="Picture files"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          choose(e.target.files);
          e.target.value = '';
        }}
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
          <div
            className={cx(
              'overflow-hidden rounded-lg border bg-surface',
              dragging ? 'border-dashed border-ink' : 'border-line',
            )}
          >
            <ViewTabs
              label="Picture views"
              views={[
                { id: 'all', label: 'All', count: counts?.all },
                { id: 'noAlt', label: 'Needs alt text', count: counts?.noAlt },
                { id: 'noProduct', label: 'Not on a product', count: counts?.noProduct },
              ]}
              value={filter}
              onChange={(v) => {
                setFilter(v as MediaFilter);
                reset();
              }}
            />
            <FilterBar>
              <SearchBox
                label="Search pictures"
                placeholder="File name or alt text"
                onSearch={(v) => {
                  if (v === search) return;
                  setSearch(v);
                  reset();
                }}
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
                  <option value="newest">Newest</option>
                  <option value="oldest">Oldest</option>
                  <option value="name">Name A–Z</option>
                  <option value="largest">Largest</option>
                </select>
              </label>
            </FilterBar>
            {library.isError && (
              <Alert tone="danger" className="m-3">
                {errorMessage(library.error, 'We could not load the library.')}
              </Alert>
            )}
            {library.data && items.length === 0 && (
              <p className="px-4 py-14 text-center text-muted">
                {search || filter !== 'all'
                  ? 'No pictures match.'
                  : 'No pictures yet. Drop files here or use Upload pictures.'}
              </p>
            )}
            <ul
              aria-label="Pictures"
              className="grid grid-cols-[repeat(auto-fill,minmax(148px,1fr))] gap-3 p-3 empty:hidden"
            >
              {items.map((a) => (
                <li
                  key={a.id}
                  className={cx(
                    'relative overflow-hidden rounded-lg border',
                    selected.has(a.id) ? 'border-ink' : 'border-line hover:border-line-strong',
                  )}
                >
                  <input
                    type="checkbox"
                    aria-label={`Select ${a.filename}`}
                    checked={selected.has(a.id)}
                    onChange={() => setSelected((s) => toggled(s, a.id))}
                    className="absolute start-2 top-2 size-6 accent-[var(--ink)]"
                  />
                  <button
                    type="button"
                    onClick={() => setOpenId(a.id)}
                    className="block w-full text-start"
                  >
                    {/* Served by the API without sign-in; a plain image keeps the admin independent of the image optimizer. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={mediaUrl(brandId, a.id, 'thumbnail')}
                      alt={altOf(a)}
                      className="aspect-square w-full border-b border-line bg-sunken object-cover"
                    />
                    <span className="block px-2.5 py-2">
                      <span className="block truncate text-[13px] font-medium">{a.filename}</span>
                      {altOf(a) ? (
                        <span className="block text-xs text-muted">
                          {a.usedOn?.length
                            ? `Used on ${a.usedOn.length} ${a.usedOn.length === 1 ? 'product' : 'products'}`
                            : 'Not on a product'}
                        </span>
                      ) : (
                        <StatusTag value="PENDING" label="Needs alt text" />
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="px-3">
              <Pager
                page={page}
                pageSize={PAGE_SIZE}
                total={library.data?.total ?? 0}
                onPage={(p) => {
                  setPage(p);
                  setSelected(new Set());
                }}
              />
            </div>
          </div>
          <BulkBar count={selected.size} noun="pictures" onClear={() => setSelected(new Set())}>
            <Button size="sm" onClick={() => setConfirmDelete(true)}>
              Delete
            </Button>
          </BulkBar>
          <ConfirmDialog
            open={confirmDelete}
            title={`Delete ${selected.size} ${selected.size === 1 ? 'picture' : 'pictures'}?`}
            confirmLabel="Delete"
            danger
            busy={removeSelected.isPending}
            onConfirm={() => removeSelected.mutate()}
            onCancel={() => setConfirmDelete(false)}
          >
            The files are removed for good. Pictures in use are kept.
          </ConfirmDialog>
          <MediaDrawer
            key={openId ?? 'closed'}
            asset={index >= 0 ? items[index]! : null}
            onPrevious={index > 0 ? () => setOpenId(items[index - 1]!.id) : undefined}
            onNext={
              index >= 0 && index < items.length - 1
                ? () => setOpenId(items[index + 1]!.id)
                : undefined
            }
            onClose={() => setOpenId(null)}
          />
          <UploadDrawer key={`batch-${batch}`} chosen={files} onClose={() => setFiles([])} />
        </>
      )}
    </div>
  );
}

/** Several pictures at once, each with its own alt text. */
function UploadDrawer({ chosen, onClose }: { chosen: File[]; onClose: () => void }) {
  const { brandId } = useCatalog();
  const queryClient = useQueryClient();
  const send = useSendPicture();
  const [rows, setRows] = useState(() => chosen.map((file) => ({ file, alt: '', error: '' })));
  const [stages, setStages] = useState<Record<number, UploadStage | null>>({});

  const upload = useMutation({
    mutationFn: async () => {
      const failed: typeof rows = [];
      setStages({});
      // One at a time, so one refused file does not stop the others.
      for (const [i, row] of rows.entries()) {
        const show = (stage: UploadStage | null) => setStages((all) => ({ ...all, [i]: stage }));
        await send(row.file, row.alt.trim() ? { altText: row.alt.trim() } : {}, show)
          .catch((e) => failed.push({ ...row, error: errorMessage(e) }))
          .finally(() => show(null));
      }
      return failed;
    },
    onSuccess: async (failed) => {
      await queryClient.invalidateQueries({ queryKey: ['catalog', brandId, 'media'] });
      if (failed.length) setRows(failed);
      else onClose();
    },
  });

  return (
    <Drawer
      open={chosen.length > 0}
      title={`Upload ${rows.length} ${rows.length === 1 ? 'picture' : 'pictures'}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={upload.isPending} onClick={() => upload.mutate()}>
            Upload
          </Button>
        </>
      }
    >
      {rows.map((row, i) => (
        <div key={`${row.file.name}-${i}`} className="mt-4 first:mt-0">
          <TextField
            label={`Alt text for ${row.file.name}`}
            placeholder="What the picture shows"
            error={row.error || undefined}
            value={row.alt}
            onChange={(e) =>
              setRows((all) => all.map((r, n) => (n === i ? { ...r, alt: e.target.value } : r)))
            }
          />
          <UploadProgress stage={stages[i] ?? null} name={row.file.name} />
        </div>
      ))}
    </Drawer>
  );
}

function MediaDrawer({
  asset,
  onPrevious,
  onNext,
  onClose,
}: {
  asset: MediaAsset | null;
  onPrevious: (() => void) | undefined;
  onNext: (() => void) | undefined;
  onClose: () => void;
}) {
  const { brandId, api } = useCatalog();
  const queryClient = useQueryClient();
  const [en, setEn] = useState(() => (asset ? altOf(asset, 'en') : ''));
  const [ar, setAr] = useState(() => (asset ? altOf(asset, 'ar') : ''));
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const done = async () => {
    await queryClient.invalidateQueries({ queryKey: ['catalog', brandId, 'media'] });
    onClose();
  };

  const save = useMutation({
    mutationFn: () => {
      if (!en.trim()) throw new Error('Enter the English alt text.');
      return api.put(`media/${asset!.id}/alt`, {
        translations: [
          { language: 'en', altText: en.trim() },
          ...(ar.trim() ? [{ language: 'ar', altText: ar.trim() }] : []),
        ],
      });
    },
    onSuccess: done,
    onError: (e) => setError(e instanceof Error && !('status' in e) ? e.message : errorMessage(e)),
  });

  const remove = useMutation({
    mutationFn: () => api.del(`media/${asset!.id}`),
    onSuccess: async () => {
      setConfirmDelete(false);
      await done();
    },
    onError: (e) => {
      setConfirmDelete(false);
      setError(errorMessage(e));
    },
  });

  return (
    <>
      <Drawer
        wide
        open={asset !== null}
        title={asset?.filename ?? 'Picture'}
        onClose={onClose}
        footer={
          <>
            <Button
              variant="danger"
              className="me-auto"
              disabled={!!asset?.usedOn?.length}
              onClick={() => setConfirmDelete(true)}
            >
              Delete
            </Button>
            <Button disabled={!onPrevious} onClick={onPrevious}>
              Previous
            </Button>
            <Button disabled={!onNext} onClick={onNext}>
              Next
            </Button>
            <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
              Save alt text
            </Button>
          </>
        }
      >
        {asset && brandId && (
          <>
            {error && (
              <Alert tone="danger" className="mb-4">
                {error}
              </Alert>
            )}
            <div className="grid items-start gap-5 sm:grid-cols-2">
              <div>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={mediaUrl(brandId, asset.id, 'medium')}
                  alt={altOf(asset)}
                  className="w-full rounded-lg border border-line bg-sunken"
                />
                <p className="mt-2 text-xs text-muted">
                  {asset.width} × {asset.height} · {Math.round(asset.byteSize / 1024)} KB
                </p>
              </div>
              <div>
                <TextField
                  label="Alt text (English)"
                  value={en}
                  onChange={(e) => setEn(e.target.value)}
                />
                <TextField
                  label="Alt text (Arabic, optional)"
                  dir="rtl"
                  value={ar}
                  onChange={(e) => setAr(e.target.value)}
                />
                <p className="mt-5 border-t border-line pt-4 text-[13px] font-medium">Used on</p>
                {asset.usedOn?.length ? (
                  <ul className="mt-1 text-[13px]">
                    {asset.usedOn.map((p) => (
                      <li key={p.id}>
                        <Link href={`/products/${p.id}`} className="hover:underline">
                          {p.name}
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-[13px] text-muted">No product</p>
                )}
              </div>
            </div>
          </>
        )}
      </Drawer>
      <ConfirmDialog
        open={confirmDelete}
        title="Delete this picture?"
        confirmLabel="Delete picture"
        danger
        busy={remove.isPending}
        onConfirm={() => remove.mutate()}
        onCancel={() => setConfirmDelete(false)}
      >
        The file is removed for good. A picture that a product or variation uses cannot be deleted.
      </ConfirmDialog>
    </>
  );
}
