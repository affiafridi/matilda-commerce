'use client';

import { useQuery } from '@tanstack/react-query';
import { type ContentLink } from '@matilda/validation';
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';
import { altOf } from '@/components/catalog/media-screen';
import { marketLabel } from '@/components/delivery/shared';
import { SelectField } from '@/components/ui/kit';
import { TextField } from '@/components/ui/primitives';
import { type MediaAsset, type Taxon, itemsOf, mediaUrl, nameIn } from '@/lib/catalog';
import { type PageSummary, titleOf } from '@/lib/content';
import { http } from '@/lib/http';
import { useBrandPlaces, useProducts } from '@/lib/ops';

export interface Choice {
  id: string;
  label: string;
}

/** Everything a section, banner or menu entry can point at, within one brand. */
export function useTargets(brandId: string | null) {
  const base = `/admin/brands/${brandId}`;
  const { products, nameOf } = useProducts(brandId);
  const taxa = (resource: 'categories' | 'collections') => ({
    queryKey: ['content', brandId, resource],
    enabled: !!brandId,
    queryFn: async () =>
      itemsOf(await http.get<Taxon[] | { items: Taxon[] }>(`${base}/catalog/${resource}`)).map(
        (t) => ({ id: t.id, label: nameIn(t.translations) }),
      ),
  });
  const categories = useQuery(taxa('categories'));
  const collections = useQuery(taxa('collections'));
  const pages = useQuery({
    queryKey: ['content', brandId, 'page-choices'],
    enabled: !!brandId,
    queryFn: async () =>
      (await http.get<{ items: PageSummary[] }>(`${base}/content/pages?pageSize=100`)).items
        .filter((p) => p.status !== 'ARCHIVED' && p.kind !== 'HOMEPAGE')
        .map((p) => ({ id: p.id, label: titleOf(p.translations) })),
  });
  const media = useQuery({
    queryKey: ['catalog', brandId, 'media', 'picker'],
    enabled: !!brandId,
    queryFn: async () =>
      (await http.get<{ items: MediaAsset[] }>(`${base}/catalog/media?limit=100`)).items,
  });
  return {
    products: products.map((p) => ({ id: p.id, label: nameOf(p.id) })),
    categories: categories.data ?? [],
    collections: collections.data ?? [],
    pages: pages.data ?? [],
    media: media.data ?? [],
  };
}
export type Targets = ReturnType<typeof useTargets>;

export function ChoiceField({
  label,
  value,
  choices,
  onChange,
  empty = 'Choose one',
  disabled,
  help,
}: {
  label: string;
  value: string;
  choices: Choice[];
  onChange: (id: string) => void;
  empty?: string;
  disabled?: boolean;
  help?: string;
}) {
  // A saved target that is no longer listed stays selected rather than silently changing.
  const unlisted = value && !choices.some((c) => c.id === value);
  return (
    <SelectField
      label={label}
      help={help}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">{empty}</option>
      {unlisted && <option value={value}>Current choice (not in this list)</option>}
      {choices.map((c) => (
        <option key={c.id} value={c.id}>
          {c.label}
        </option>
      ))}
    </SelectField>
  );
}

export function MarketField({
  value,
  onChange,
  disabled,
}: {
  value: string | null;
  onChange: (id: string | null) => void;
  disabled?: boolean;
}) {
  const { markets } = useBrandPlaces();
  return (
    <SelectField
      label="Market"
      value={value ?? ''}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value || null)}
    >
      <option value="">All markets of the brand</option>
      {markets.map((m) => (
        <option key={m.id} value={m.id}>
          {marketLabel(m)}
        </option>
      ))}
    </SelectField>
  );
}

export function MediaField({
  brandId,
  label,
  value,
  media,
  onChange,
  disabled,
  empty = 'Choose a picture',
}: {
  brandId: string;
  label: string;
  value: string;
  media: MediaAsset[];
  onChange: (id: string) => void;
  disabled?: boolean;
  empty?: string;
}) {
  return (
    <div className="mt-4 flex items-end gap-3 first:mt-0">
      <div className="min-w-0 flex-1">
        <ChoiceField
          label={label}
          value={value}
          empty={empty}
          disabled={disabled}
          help="Pictures are uploaded in the media library."
          choices={media.map((a) => ({ id: a.id, label: altOf(a) || a.filename }))}
          onChange={onChange}
        />
      </div>
      {value && (
        // eslint-disable-next-line @next/next/no-img-element -- served by the API, already sized
        <img
          src={mediaUrl(brandId, value, 'thumbnail')}
          alt=""
          className="mb-5 size-12 rounded-md border border-line object-cover"
        />
      )}
    </div>
  );
}

const LINK_KINDS = [
  ['', 'No link'],
  ['PAGE', 'A page'],
  ['CATEGORY', 'A category'],
  ['COLLECTION', 'A collection'],
  ['PRODUCT', 'A product'],
  ['PATH', 'An address on this site'],
  ['EXTERNAL', 'Another website'],
] as const;

/** A link being edited; it may still lack its target. */
export type LinkDraft = { kind: ContentLink['kind']; value: string } | null;

export const draftOfLink = (link: ContentLink | null | undefined): LinkDraft => {
  if (!link) return null;
  if (link.kind === 'PATH') return { kind: link.kind, value: link.path };
  if (link.kind === 'EXTERNAL') return { kind: link.kind, value: link.url };
  return { kind: link.kind, value: link.targetId };
};

export const linkOfDraft = (draft: LinkDraft): ContentLink | undefined => {
  if (!draft) return undefined;
  const value = draft.value.trim();
  if (draft.kind === 'PATH') return { kind: 'PATH', path: value };
  if (draft.kind === 'EXTERNAL') return { kind: 'EXTERNAL', url: value };
  return { kind: draft.kind, targetId: value };
};

export function LinkField({
  label,
  value,
  targets,
  onChange,
  disabled,
}: {
  label: string;
  value: LinkDraft;
  targets: Targets;
  onChange: (link: LinkDraft) => void;
  disabled?: boolean;
}) {
  const kind = value?.kind ?? '';
  const choices: Partial<Record<ContentLink['kind'], Choice[]>> = {
    PAGE: targets.pages,
    CATEGORY: targets.categories,
    COLLECTION: targets.collections,
    PRODUCT: targets.products,
  };
  return (
    <div className="mt-4 grid items-start gap-3 first:mt-0 sm:grid-cols-2 [&>*]:!mt-0">
      <SelectField
        label={label}
        value={kind}
        disabled={disabled}
        onChange={(e) => {
          const next = e.target.value as ContentLink['kind'] | '';
          onChange(next ? { kind: next, value: '' } : null);
        }}
      >
        {LINK_KINDS.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </SelectField>
      {value && choices[value.kind] && (
        <ChoiceField
          label={`${label}: target`}
          value={value.value}
          disabled={disabled}
          choices={choices[value.kind] ?? []}
          onChange={(v) => onChange({ ...value, value: v })}
        />
      )}
      {value && !choices[value.kind] && (
        <TextField
          label={`${label}: address`}
          placeholder={value.kind === 'PATH' ? '/about-us' : 'https://'}
          value={value.value}
          disabled={disabled}
          onChange={(e) => onChange({ ...value, value: e.target.value })}
        />
      )}
    </div>
  );
}

/** English beside Arabic; Arabic is written right to left and may be left empty until launch. */
export function Bilingual({
  label,
  en,
  ar,
  onChange,
  disabled,
  multiline,
}: {
  label: string;
  en: string;
  ar: string;
  onChange: (next: { en: string; ar: string }) => void;
  disabled?: boolean;
  multiline?: boolean;
}) {
  const field = (lang: 'en' | 'ar', value: string) => {
    const name = `${label} (${lang === 'en' ? 'English' : 'Arabic'})`;
    const change = (v: string) => onChange({ en, ar, [lang]: v });
    const direction = lang === 'ar' ? 'rtl' : 'ltr';
    return multiline ? (
      <label className="block text-[13px] font-medium">
        {name}
        <textarea
          rows={3}
          dir={direction}
          lang={lang}
          value={value}
          disabled={disabled}
          onChange={(e) => change(e.target.value)}
          className="mt-1 w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-sm font-normal disabled:bg-sunken disabled:text-muted"
        />
      </label>
    ) : (
      <TextField
        label={name}
        dir={direction}
        lang={lang}
        value={value}
        disabled={disabled}
        onChange={(e) => change(e.target.value)}
      />
    );
  };
  return (
    <div className="mt-4 grid items-start gap-3 first:mt-0 sm:grid-cols-2 [&>*]:!mt-0">
      {field('en', en)}
      {field('ar', ar)}
    </div>
  );
}

/** Move up, move down and remove, for ordered lists edited without dragging. */
export function OrderButtons({
  what,
  index,
  count,
  onMove,
  onRemove,
  disabled,
}: {
  what: string;
  index: number;
  count: number;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
  disabled?: boolean;
}) {
  const button =
    'flex size-8 items-center justify-center rounded-md hover:bg-sunken disabled:cursor-not-allowed disabled:opacity-40';
  return (
    <div className="flex shrink-0 gap-1">
      <button
        type="button"
        className={button}
        aria-label={`Move ${what} up`}
        disabled={disabled || index === 0}
        onClick={() => onMove(-1)}
      >
        <ArrowUp size={16} aria-hidden />
      </button>
      <button
        type="button"
        className={button}
        aria-label={`Move ${what} down`}
        disabled={disabled || index === count - 1}
        onClick={() => onMove(1)}
      >
        <ArrowDown size={16} aria-hidden />
      </button>
      <button
        type="button"
        className={`${button} text-danger`}
        aria-label={`Remove ${what}`}
        disabled={disabled}
        onClick={onRemove}
      >
        <Trash2 size={16} aria-hidden />
      </button>
    </div>
  );
}
