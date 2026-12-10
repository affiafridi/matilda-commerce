'use client';

import {
  MAX_SECTIONS_PER_PAGE,
  type PageSection,
  type RichText,
  SECTION_TYPES,
  type SectionType,
} from '@matilda/validation';
import { useState } from 'react';
import { Checkbox, SelectField } from '@/components/ui/kit';
import { Button, TextField } from '@/components/ui/primitives';
import { type Banner, PLACEMENT_LABEL, local, moved } from '@/lib/content';
import { toInt } from '@/lib/ops';
import { RichTextEditor } from './rich-text-editor';
import {
  Bilingual,
  type Choice,
  ChoiceField,
  LinkField,
  MediaField,
  OrderButtons,
  type Targets,
  draftOfLink,
  linkOfDraft,
} from './shared';

export const SECTION_LABEL: Record<SectionType, string> = {
  HERO: 'Main picture',
  BANNER_ROW: 'Row of banners',
  PRODUCT_RAIL: 'Row of products',
  CATEGORY_TILES: 'Category tiles',
  TEXT: 'Text',
  FAQ: 'Questions and answers',
  DELIVERY_AREAS: 'Delivery areas',
};

/** A section with a key of its own, so that moving one keeps its editor with it. */
export interface DraftSection {
  key: number;
  section: PageSection;
}

let nextKey = 0;
export const draftSections = (sections: PageSection[]): DraftSection[] =>
  sections.map((section) => ({ key: ++nextKey, section }));

const emptyDoc = (): RichText => ({ type: 'doc', content: [{ type: 'paragraph' }] });
const isBlank = (doc: RichText | undefined) =>
  !doc || !/"(text|horizontalRule)"/.test(JSON.stringify(doc.content));

function blank(type: SectionType): PageSection {
  switch (type) {
    case 'HERO':
      return { type, visible: true, heading: { en: '' }, mediaId: '' };
    case 'BANNER_ROW':
      return { type, visible: true, bannerIds: [] };
    case 'PRODUCT_RAIL':
      return {
        type,
        visible: true,
        heading: { en: '' },
        source: { kind: 'COLLECTION', collectionId: '' },
        limit: 8,
      };
    case 'CATEGORY_TILES':
      return { type, visible: true, categoryIds: [] };
    case 'TEXT':
      return { type, visible: true, body: { en: emptyDoc() } };
    case 'FAQ':
      return { type, visible: true, items: [{ question: { en: '' }, answer: { en: '' } }] };
    case 'DELIVERY_AREAS':
      return { type, visible: true };
  }
}

type Words = { en: string; ar?: string } | undefined;
const optional = (text: Words) =>
  text?.en.trim() || text?.ar?.trim() ? local(text.en, text.ar) : undefined;

/** What is sent to the server: untouched second languages and empty optional texts are left out. */
export function cleanSection(s: PageSection): PageSection {
  switch (s.type) {
    case 'HERO':
      return {
        ...s,
        heading: local(s.heading.en, s.heading.ar),
        subheading: optional(s.subheading),
      };
    case 'PRODUCT_RAIL':
      return { ...s, heading: local(s.heading.en, s.heading.ar) };
    case 'CATEGORY_TILES':
      return { ...s, heading: optional(s.heading) };
    case 'TEXT':
      return { ...s, body: isBlank(s.body.ar) ? { en: s.body.en } : s.body };
    case 'DELIVERY_AREAS':
      return { ...s, heading: optional(s.heading) };
    case 'FAQ':
      return {
        ...s,
        heading: optional(s.heading),
        items: s.items.map((i) => ({
          question: local(i.question.en, i.question.ar),
          answer: local(i.answer.en, i.answer.ar),
        })),
      };
    default:
      return s;
  }
}

/** The page's sections in order. Editors choose content; the brand theme decides the looks. */
export function SectionList({
  brandId,
  value,
  onChange,
  targets,
  banners,
  disabled,
}: {
  brandId: string;
  value: DraftSection[];
  onChange: (next: DraftSection[]) => void;
  targets: Targets;
  banners: Banner[];
  disabled?: boolean;
}) {
  const [adding, setAdding] = useState<SectionType>('TEXT');
  const set = (index: number, section: PageSection) =>
    onChange(value.map((d, i) => (i === index ? { ...d, section } : d)));

  return (
    <>
      {value.length === 0 && (
        <p className="text-[13px] text-muted">
          No sections yet. A page needs at least one visible section before it can be published.
        </p>
      )}
      <ol className="space-y-4">
        {value.map(({ key, section }, i) => {
          const name = `section ${i + 1}`;
          return (
            <li key={key} aria-label={`Section ${i + 1}: ${SECTION_LABEL[section.type]}`}>
              <div className="rounded-md border border-line-strong">
                <div className="flex items-center justify-between gap-2 border-b border-line bg-sunken px-3 py-1">
                  <h3 className="text-[13px] font-semibold">
                    {i + 1}. {SECTION_LABEL[section.type]}
                    {!section.visible && <span className="font-normal text-muted"> (hidden)</span>}
                  </h3>
                  <OrderButtons
                    what={name}
                    index={i}
                    count={value.length}
                    disabled={disabled}
                    onMove={(by) => onChange(moved(value, i, by))}
                    onRemove={() => onChange(value.filter((_, n) => n !== i))}
                  />
                </div>
                <div className="p-3">
                  <Fields
                    brandId={brandId}
                    section={section}
                    onChange={(s) => set(i, s)}
                    targets={targets}
                    banners={banners}
                    disabled={disabled}
                  />
                  <Checkbox
                    label="Shown on the page"
                    checked={section.visible}
                    disabled={disabled}
                    onChange={(e) => set(i, { ...section, visible: e.target.checked })}
                  />
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      {!disabled && value.length < MAX_SECTIONS_PER_PAGE && (
        <div className="mt-4 flex flex-wrap items-end gap-2">
          <SelectField
            compact
            label="Kind of section"
            value={adding}
            onChange={(e) => setAdding(e.target.value as SectionType)}
          >
            {SECTION_TYPES.map((t) => (
              <option key={t} value={t}>
                {SECTION_LABEL[t]}
              </option>
            ))}
          </SelectField>
          <Button onClick={() => onChange([...value, ...draftSections([blank(adding)])])}>
            Add section
          </Button>
        </div>
      )}
    </>
  );
}

/** Several things chosen one by one, kept in the order shown. */
function PickList({
  label,
  value,
  choices,
  max,
  onChange,
  disabled,
}: {
  label: string;
  value: string[];
  choices: Choice[];
  max: number;
  onChange: (ids: string[]) => void;
  disabled?: boolean;
}) {
  const nameOf = (id: string) => choices.find((c) => c.id === id)?.label ?? 'Not in this list';
  return (
    <div className="mt-4 first:mt-0">
      {value.length > 0 && (
        <ol aria-label={`${label}: chosen`} className="mb-2 divide-y divide-line">
          {value.map((id, i) => (
            <li key={id} className="flex items-center justify-between gap-2 py-1 text-[13px]">
              <span>{nameOf(id)}</span>
              <OrderButtons
                what={nameOf(id)}
                index={i}
                count={value.length}
                disabled={disabled}
                onMove={(by) => onChange(moved(value, i, by))}
                onRemove={() => onChange(value.filter((v) => v !== id))}
              />
            </li>
          ))}
        </ol>
      )}
      {value.length < max && (
        <ChoiceField
          label={label}
          value=""
          empty="Choose to add"
          disabled={disabled}
          choices={choices.filter((c) => !value.includes(c.id))}
          onChange={(id) => id && onChange([...value, id])}
        />
      )}
    </div>
  );
}

function Fields({
  brandId,
  section: s,
  onChange,
  targets,
  banners,
  disabled,
}: {
  brandId: string;
  section: PageSection;
  onChange: (s: PageSection) => void;
  targets: Targets;
  banners: Banner[];
  disabled?: boolean;
}) {
  const words = (label: string, text: Words, set: (t: { en: string; ar: string }) => void) => (
    <Bilingual
      label={label}
      en={text?.en ?? ''}
      ar={text?.ar ?? ''}
      disabled={disabled}
      onChange={set}
    />
  );

  switch (s.type) {
    case 'HERO':
      return (
        <>
          {words('Heading', s.heading, (heading) => onChange({ ...s, heading }))}
          {words('Line below (optional)', s.subheading, (subheading) =>
            onChange({ ...s, subheading }),
          )}
          <MediaField
            brandId={brandId}
            label="Picture"
            value={s.mediaId}
            media={targets.media}
            disabled={disabled}
            onChange={(mediaId) => onChange({ ...s, mediaId })}
          />
          <LinkField
            label="Link"
            value={draftOfLink(s.link)}
            targets={targets}
            disabled={disabled}
            onChange={(d) => onChange({ ...s, link: linkOfDraft(d) })}
          />
        </>
      );
    case 'BANNER_ROW':
      return (
        <PickList
          label="Banner"
          max={6}
          value={s.bannerIds}
          disabled={disabled}
          choices={banners
            .filter((b) => b.status !== 'ARCHIVED')
            .map((b) => ({
              id: b.id,
              label: `${b.translations.find((t) => t.language === 'en')?.heading ?? 'Banner without heading'} (${PLACEMENT_LABEL[b.placement]})`,
            }))}
          onChange={(bannerIds) => onChange({ ...s, bannerIds })}
        />
      );
    case 'PRODUCT_RAIL': {
      const source = s.source;
      return (
        <>
          {words('Heading', s.heading, (heading) => onChange({ ...s, heading }))}
          <SelectField
            label="Products come from"
            value={source.kind}
            disabled={disabled}
            onChange={(e) => {
              const kind = e.target.value;
              onChange({
                ...s,
                source:
                  kind === 'CATEGORY'
                    ? { kind, categoryId: '' }
                    : kind === 'PRODUCTS'
                      ? { kind, productIds: [] }
                      : { kind: 'COLLECTION', collectionId: '' },
              });
            }}
          >
            <option value="COLLECTION">A collection</option>
            <option value="CATEGORY">A category</option>
            <option value="PRODUCTS">Products chosen here</option>
          </SelectField>
          {source.kind === 'COLLECTION' && (
            <ChoiceField
              label="Collection"
              value={source.collectionId}
              choices={targets.collections}
              disabled={disabled}
              onChange={(collectionId) =>
                onChange({ ...s, source: { kind: 'COLLECTION', collectionId } })
              }
            />
          )}
          {source.kind === 'CATEGORY' && (
            <ChoiceField
              label="Category"
              value={source.categoryId}
              choices={targets.categories}
              disabled={disabled}
              onChange={(categoryId) =>
                onChange({ ...s, source: { kind: 'CATEGORY', categoryId } })
              }
            />
          )}
          {source.kind === 'PRODUCTS' && (
            <PickList
              label="Product"
              max={24}
              value={source.productIds}
              choices={targets.products}
              disabled={disabled}
              onChange={(productIds) =>
                onChange({ ...s, source: { kind: 'PRODUCTS', productIds } })
              }
            />
          )}
          <TextField
            label="Number of products shown"
            inputMode="numeric"
            disabled={disabled}
            value={s.limit ? String(s.limit) : ''}
            onChange={(e) => onChange({ ...s, limit: toInt(e.target.value) ?? 0 })}
          />
        </>
      );
    }
    case 'CATEGORY_TILES':
      return (
        <>
          {words('Heading (optional)', s.heading, (heading) => onChange({ ...s, heading }))}
          <PickList
            label="Category"
            max={12}
            value={s.categoryIds}
            choices={targets.categories}
            disabled={disabled}
            onChange={(categoryIds) => onChange({ ...s, categoryIds })}
          />
        </>
      );
    case 'TEXT':
      return (
        <>
          <RichTextEditor
            label="Text (English)"
            language="en"
            value={s.body.en}
            disabled={disabled}
            onChange={(en) => onChange({ ...s, body: { ...s.body, en } })}
          />
          <RichTextEditor
            label="Text (Arabic)"
            language="ar"
            value={s.body.ar}
            disabled={disabled}
            onChange={(ar) => onChange({ ...s, body: { ...s.body, ar } })}
          />
        </>
      );
    case 'DELIVERY_AREAS':
      return (
        <>
          {words('Heading (optional)', s.heading, (heading) => onChange({ ...s, heading }))}
          <p className="mt-2 text-xs text-muted">
            Lists the areas this market delivers to and the order-by time for today, straight from
            Delivery settings. Change those there; this page follows.
          </p>
        </>
      );
    case 'FAQ':
      return (
        <>
          {words('Heading (optional)', s.heading, (heading) => onChange({ ...s, heading }))}
          {s.items.map((item, i) => {
            const setItem = (next: typeof item) =>
              onChange({ ...s, items: s.items.map((v, n) => (n === i ? next : v)) });
            return (
              <fieldset key={i} className="mt-4 border-t border-line pt-3">
                <legend className="sr-only">Question {i + 1}</legend>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-muted">Question {i + 1}</span>
                  <OrderButtons
                    what={`question ${i + 1}`}
                    index={i}
                    count={s.items.length}
                    disabled={disabled}
                    onMove={(by) => onChange({ ...s, items: moved(s.items, i, by) })}
                    onRemove={() => onChange({ ...s, items: s.items.filter((_, n) => n !== i) })}
                  />
                </div>
                {words('Question', item.question, (question) => setItem({ ...item, question }))}
                <Bilingual
                  multiline
                  label="Answer"
                  en={item.answer.en}
                  ar={item.answer.ar ?? ''}
                  disabled={disabled}
                  onChange={(answer) => setItem({ ...item, answer })}
                />
              </fieldset>
            );
          })}
          {!disabled && s.items.length < 30 && (
            <Button
              className="mt-3"
              onClick={() =>
                onChange({
                  ...s,
                  items: [...s.items, { question: { en: '' }, answer: { en: '' } }],
                })
              }
            >
              Add question
            </Button>
          )}
        </>
      );
  }
}
