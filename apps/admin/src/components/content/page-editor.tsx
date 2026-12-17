'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PageTranslationInput } from '@matilda/validation';
import { useEffect, useState } from 'react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  DataTable,
  Drawer,
  PageHeader,
  Section,
  SelectField,
  StatusTag,
} from '@/components/ui/kit';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { useCan } from '@/lib/auth';
import { LANGUAGES, fromLocalInput, toLocalInput } from '@/lib/catalog';
import {
  type Banner,
  KIND_LABEL,
  type PageDetail,
  problemText,
  suggestSlug,
  titleOf,
} from '@/lib/content';
import { NeedsBrand, nameOf, useBrandApi } from '@/lib/ops';
import { OverrideDrawer } from '@/components/seo/override-drawer';
import { SectionList, cleanSection, draftSections } from './section-editor';
import { ChoiceField, MarketField, MediaField, useTargets } from './shared';
import { formatDateTime } from '@/lib/forms';

interface BlogCategory {
  id: string;
  translations: Array<{ language: string; name: string }>;
}

/** One page or blog post: its working copy, publishing and earlier publications. */
export function PageEditor({ id }: { id: string }) {
  const { brandId, ready, api } = useBrandApi('content');
  const page = useQuery({
    queryKey: ['content', brandId, 'page', id],
    enabled: !!brandId,
    // Refreshing behind the editor's back would throw away what is being typed.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnMount: 'always',
    queryFn: () => api.get<PageDetail>(`pages/${id}`),
  });

  if (!brandId) return <NeedsBrand ready={ready} what="Pages" />;
  if (page.isError) {
    return (
      <>
        <PageHeader title="Page" crumbs={[{ label: 'Pages and blog', href: '/content/pages' }]} />
        <Alert tone="danger">{problemText(page.error, 'We could not load this page.')}</Alert>
      </>
    );
  }
  if (!page.data || page.isFetchedAfterMount === false)
    return <p className="text-muted">Loading</p>;
  return (
    <Editor
      key={`${page.data.draftVersion}:${page.data.updatedAt}`}
      brandId={brandId}
      page={page.data}
    />
  );
}

type Draft = Record<'en' | 'ar', Record<keyof Omit<PageTranslationInput, 'language'>, string>>;

const draftTranslations = (page: PageDetail): Draft => {
  const of = (language: string) => {
    const t = page.translations.find((x) => x.language === language);
    return {
      title: t?.title ?? '',
      slug: t?.slug ?? '',
      excerpt: t?.excerpt ?? '',
      seoTitle: t?.seoTitle ?? '',
      seoDescription: t?.seoDescription ?? '',
    };
  };
  return { en: of('en'), ar: of('ar') };
};

function Editor({ brandId, page }: { brandId: string; page: PageDetail }) {
  const { api } = useBrandApi('content');
  const queryClient = useQueryClient();
  const canEdit = useCan('cms.edit') && page.status !== 'ARCHIVED';
  const canPublish = useCan('cms.publish');
  const targets = useTargets(brandId);
  const banners = useQuery({
    queryKey: ['content', brandId, 'banners', ''],
    queryFn: async () => (await api.get<{ items: Banner[] }>('banners')).items,
  });
  const categories = useQuery({
    queryKey: ['content', brandId, 'blog-categories'],
    enabled: page.kind === 'BLOG_POST',
    queryFn: async () => (await api.get<{ items: BlogCategory[] }>('blog-categories')).items,
  });

  const [text, setText] = useState(() => draftTranslations(page));
  const [marketId, setMarketId] = useState(page.marketId);
  const [sections, setSections] = useState(() => draftSections(page.sections));
  const [blogCategoryId, setBlogCategoryId] = useState(page.blogCategoryId ?? '');
  const [authorName, setAuthorName] = useState(page.authorName ?? '');
  const [coverMediaId, setCoverMediaId] = useState(page.coverMediaId ?? '');
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<'publish' | 'unpublish' | 'archive' | null>(null);
  const [scheduling, setScheduling] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [options, setOptions] = useState(false);
  const canSeeSearch = useCan('seo.view');

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const edit =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setDirty(true);
    };

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['content', brandId] });

  const save = useMutation({
    mutationFn: () => {
      const others = page.translations.filter((t) => t.language !== 'en' && t.language !== 'ar');
      const translations = LANGUAGES.map((l) => l.code)
        .filter((language) => language === 'en' || text[language].title.trim())
        .map((language) => {
          const t = text[language];
          return {
            language,
            title: t.title.trim(),
            slug: t.slug.trim() || null,
            excerpt: t.excerpt.trim() || null,
            seoTitle: t.seoTitle.trim() || null,
            seoDescription: t.seoDescription.trim() || null,
          };
        });
      if (!translations[0]?.title) throw new Error('Give the page a title in English.');
      return api.patch<PageDetail>(`pages/${page.id}`, {
        draftVersion: page.draftVersion,
        marketId,
        translations: [...translations, ...others],
        sections: sections.map((d) => cleanSection(d.section)),
        ...(page.kind === 'BLOG_POST' && {
          blogCategoryId: blogCategoryId || null,
          authorName: authorName.trim() || null,
          coverMediaId: coverMediaId || null,
        }),
      });
    },
    onSuccess: async (saved) => {
      setError(null);
      setDirty(false);
      queryClient.setQueryData(['content', brandId, 'page', page.id], saved);
      await refresh();
    },
    onError: (e) => setError(problemText(e)),
  });

  const act = useMutation({
    mutationFn: ({ action, body }: { action: string; body?: object }) =>
      api.post(`pages/${page.id}/${action}`, body ?? {}),
    onSuccess: async () => {
      setError(null);
      setConfirming(null);
      setScheduling(false);
      await refresh();
    },
    onError: (e) => {
      setConfirming(null);
      setError(problemText(e));
    },
  });

  const publishable = canPublish && page.status !== 'ARCHIVED';
  const waiting = dirty ? 'Save your changes first.' : undefined;

  return (
    <>
      <PageHeader
        title={titleOf(page.translations)}
        crumbs={[
          { label: 'Pages and blog', href: '/content/pages' },
          { label: KIND_LABEL[page.kind] },
        ]}
        status={<StatusTag value={page.status} />}
        actions={
          <>
            {canSeeSearch && <Button onClick={() => setOptions(true)}>Search options</Button>}
            <Button disabled={dirty} title={waiting} onClick={() => setPreviewing(true)}>
              Preview
            </Button>
            {canEdit && (
              <Button busy={save.isPending} disabled={!dirty} onClick={() => save.mutate()}>
                Save draft
              </Button>
            )}
            {publishable && (
              <Button
                variant="primary"
                disabled={dirty}
                title={waiting}
                onClick={() => setConfirming('publish')}
              >
                {page.status === 'PUBLISHED' ? 'Publish changes' : 'Publish'}
              </Button>
            )}
          </>
        }
      />
      {error && (
        <Alert tone="danger" className="mb-4">
          {error}
        </Alert>
      )}
      {dirty && (
        <Alert tone="warn" className="mb-4">
          You have changes that are not saved yet.
        </Alert>
      )}
      {page.status === 'SCHEDULED' && page.publishAt && (
        <Alert tone="info" className="mb-4">
          Goes live on {formatDateTime(page.publishAt)}.
        </Alert>
      )}
      {(page.status === 'PUBLISHED' || page.status === 'SCHEDULED') && page.unpublishAt && (
        <Alert tone="info" className="mb-4">
          Goes offline on {formatDateTime(page.unpublishAt)}. Publishing changes keeps this date.
          {canPublish && page.status === 'PUBLISHED' && (
            <Button
              className="ms-3"
              busy={act.isPending}
              disabled={dirty}
              title={waiting}
              onClick={() => act.mutate({ action: 'publish', body: { unpublishAt: null } })}
            >
              Publish with no end date
            </Button>
          )}
        </Alert>
      )}

      <Section title="Title and address">
        <div className="mb-4 grid items-start gap-x-4 gap-y-5 lg:grid-cols-2">
          {LANGUAGES.map(({ code, name }) => {
            const t = text[code];
            const set = (patch: Partial<typeof t>) =>
              edit(setText)({ ...text, [code]: { ...t, ...patch } });
            const direction = code === 'ar' ? 'rtl' : 'ltr';
            return (
              <fieldset key={code} className="min-w-0">
                <legend className="mb-1 text-xs font-semibold text-muted">{name}</legend>
                <TextField
                  label={`Title (${name})`}
                  dir={direction}
                  disabled={!canEdit}
                  value={t.title}
                  onChange={(e) => set({ title: e.target.value })}
                  onBlur={() => {
                    if (code === 'en' && !t.slug && page.kind !== 'HOMEPAGE' && t.title) {
                      set({ slug: suggestSlug(t.title) });
                    }
                  }}
                />
                {page.kind !== 'HOMEPAGE' && (
                  <TextField
                    label={`Address (${name})`}
                    help="The last part of the web address. Changing a published address redirects the old one."
                    disabled={!canEdit}
                    value={t.slug}
                    onChange={(e) => set({ slug: e.target.value })}
                  />
                )}
                <TextField
                  label={`Summary (${name}, optional)`}
                  dir={direction}
                  disabled={!canEdit}
                  value={t.excerpt}
                  onChange={(e) => set({ excerpt: e.target.value })}
                />
                <TextField
                  label={`Search title (${name}, optional)`}
                  dir={direction}
                  disabled={!canEdit}
                  value={t.seoTitle}
                  onChange={(e) => set({ seoTitle: e.target.value })}
                />
                <TextField
                  label={`Search description (${name}, optional)`}
                  dir={direction}
                  disabled={!canEdit}
                  value={t.seoDescription}
                  onChange={(e) => set({ seoDescription: e.target.value })}
                />
              </fieldset>
            );
          })}
        </div>
        <MarketField value={marketId} disabled={!canEdit} onChange={edit(setMarketId)} />
      </Section>

      {page.kind === 'BLOG_POST' && (
        <Section title="Blog post">
          <ChoiceField
            label="Blog category"
            empty="No category"
            value={blogCategoryId}
            disabled={!canEdit}
            choices={(categories.data ?? []).map((c) => ({
              id: c.id,
              label: nameOf(c.translations),
            }))}
            onChange={edit(setBlogCategoryId)}
          />
          <TextField
            label="Author name (optional)"
            disabled={!canEdit}
            value={authorName}
            onChange={(e) => edit(setAuthorName)(e.target.value)}
          />
          <MediaField
            brandId={brandId}
            label="Cover picture"
            empty="No cover"
            value={coverMediaId}
            media={targets.media}
            disabled={!canEdit}
            onChange={edit(setCoverMediaId)}
          />
        </Section>
      )}

      <Section title="Sections">
        <SectionList
          brandId={brandId}
          value={sections}
          targets={targets}
          banners={banners.data ?? []}
          disabled={!canEdit}
          onChange={edit(setSections)}
        />
      </Section>

      {canPublish && (
        <Section title="Publishing">
          <div className="flex flex-wrap gap-2">
            {(page.status === 'DRAFT' || page.status === 'SCHEDULED') && (
              <Button disabled={dirty} title={waiting} onClick={() => setScheduling(true)}>
                {page.status === 'SCHEDULED' ? 'Change schedule' : 'Schedule'}
              </Button>
            )}
            {(page.status === 'PUBLISHED' || page.status === 'SCHEDULED') && (
              <Button disabled={dirty} onClick={() => setConfirming('unpublish')}>
                {page.status === 'SCHEDULED' ? 'Cancel schedule' : 'Take offline'}
              </Button>
            )}
            {page.status !== 'ARCHIVED' && (
              <Button variant="danger" disabled={dirty} onClick={() => setConfirming('archive')}>
                Archive
              </Button>
            )}
            {page.status === 'ARCHIVED' && (
              <Button busy={act.isPending} onClick={() => act.mutate({ action: 'reopen' })}>
                Reopen as draft
              </Button>
            )}
          </div>
        </Section>
      )}

      <Revisions brandId={brandId} page={page} canRestore={canEdit && !dirty} onError={setError} />

      <ConfirmDialog
        open={confirming !== null}
        title={
          confirming === 'publish'
            ? 'Publish this page?'
            : confirming === 'archive'
              ? 'Archive this page?'
              : 'Take this page offline?'
        }
        confirmLabel={
          confirming === 'publish'
            ? 'Publish now'
            : confirming === 'archive'
              ? 'Archive'
              : 'Confirm'
        }
        danger={confirming !== 'publish'}
        busy={act.isPending}
        onCancel={() => setConfirming(null)}
        onConfirm={() => confirming && act.mutate({ action: confirming })}
      >
        {confirming === 'publish'
          ? 'Visitors will see the saved version straight away.'
          : 'Visitors will no longer see it. The draft and earlier publications are kept.'}
      </ConfirmDialog>
      {scheduling && (
        <Schedule
          page={page}
          busy={act.isPending}
          onClose={() => setScheduling(false)}
          onSchedule={(body) => act.mutate({ action: 'schedule', body })}
          error={error}
        />
      )}
      {previewing && <Preview page={page} onClose={() => setPreviewing(false)} />}
      {options && (
        <OverrideDrawer
          entity="PAGE"
          id={page.id}
          name={titleOf(page.translations)}
          onClose={() => setOptions(false)}
        />
      )}
    </>
  );
}

function Schedule({
  page,
  busy,
  error,
  onClose,
  onSchedule,
}: {
  page: PageDetail;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSchedule: (body: { publishAt: string; unpublishAt: string | null }) => void;
}) {
  const [from, setFrom] = useState(toLocalInput(page.publishAt));
  const [until, setUntil] = useState(toLocalInput(page.unpublishAt));
  const publishAt = fromLocalInput(from);
  return (
    <Drawer
      open
      title="Schedule publication"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={!publishAt}
            onClick={() =>
              publishAt && onSchedule({ publishAt, unpublishAt: fromLocalInput(until) })
            }
          >
            Schedule
          </Button>
        </>
      }
    >
      {error && (
        <Alert tone="danger" className="mb-4">
          {error}
        </Alert>
      )}
      <TextField
        label="Go live"
        type="datetime-local"
        help="In your own time zone."
        value={from}
        onChange={(e) => setFrom(e.target.value)}
      />
      <TextField
        label="Take offline (optional)"
        type="datetime-local"
        value={until}
        onChange={(e) => setUntil(e.target.value)}
      />
    </Drawer>
  );
}

interface PreviewData {
  title: string;
  excerpt: string | null;
  sections: Array<
    | { type: 'TEXT'; html: string }
    | { type: 'FAQ'; heading: string | null; items: Array<{ question: string; answer: string }> }
    | { type: 'HERO'; heading: { en: string; ar?: string } }
    | { type: 'PRODUCT_RAIL'; heading: { en: string; ar?: string } }
    | { type: 'BANNER_ROW'; bannerIds: string[] }
    | { type: 'CATEGORY_TILES'; categoryIds: string[] }
    | { type: 'DELIVERY_AREAS'; heading: string | null }
  >;
}

/** The saved words of the page. How it looks is decided by the storefront theme (Phase 8). */
function Preview({ page, onClose }: { page: PageDetail; onClose: () => void }) {
  const { brandId, api } = useBrandApi('content');
  const [language, setLanguage] = useState('en');
  const preview = useQuery({
    queryKey: ['content', brandId, 'preview', page.id, page.draftVersion, language],
    queryFn: () => api.get<PreviewData>(`pages/${page.id}/preview?language=${language}`),
  });
  const data = preview.data;
  const pick = (t: { en: string; ar?: string }) => (language === 'ar' ? t.ar || t.en : t.en);
  const placeholder = (words: string) => (
    <p className="border border-dashed border-line-strong p-3 text-xs text-muted">{words}</p>
  );
  return (
    <Drawer open title="Preview of the saved draft" onClose={onClose}>
      <SelectField label="Language" value={language} onChange={(e) => setLanguage(e.target.value)}>
        {LANGUAGES.map((l) => (
          <option key={l.code} value={l.code}>
            {l.name}
          </option>
        ))}
      </SelectField>
      {preview.isError && <Alert tone="danger">{problemText(preview.error)}</Alert>}
      {data && (
        <div dir={language === 'ar' ? 'rtl' : 'ltr'} className="mt-5 space-y-4">
          <h3 className="text-xl font-semibold">{data.title}</h3>
          {data.excerpt && <p className="text-muted">{data.excerpt}</p>}
          {data.sections.map((s, i) => (
            <div key={i}>
              {s.type === 'TEXT' && (
                // Built and sanitized by the server from the saved document (D7-05).
                <div className="rich-text text-sm" dangerouslySetInnerHTML={{ __html: s.html }} />
              )}
              {s.type === 'FAQ' && (
                <>
                  {s.heading && <h4 className="font-semibold">{s.heading}</h4>}
                  <dl className="text-sm">
                    {s.items.map((item, n) => (
                      <div key={n} className="mt-2">
                        <dt className="font-medium">{item.question}</dt>
                        <dd>{item.answer}</dd>
                      </div>
                    ))}
                  </dl>
                </>
              )}
              {s.type === 'HERO' && placeholder(`Main picture: ${pick(s.heading)}`)}
              {s.type === 'PRODUCT_RAIL' && placeholder(`Row of products: ${pick(s.heading)}`)}
              {s.type === 'BANNER_ROW' && placeholder(`Row of ${s.bannerIds.length} banner(s)`)}
              {s.type === 'DELIVERY_AREAS' &&
                placeholder(
                  `Delivery areas${s.heading ? `: ${s.heading}` : ''} (from Delivery settings)`,
                )}
              {s.type === 'CATEGORY_TILES' &&
                placeholder(`${s.categoryIds.length} category tile(s)`)}
            </div>
          ))}
        </div>
      )}
    </Drawer>
  );
}

interface RevisionRow {
  revision: number;
  createdAt: string;
  live: boolean;
}

function Revisions({
  brandId,
  page,
  canRestore,
  onError,
}: {
  brandId: string;
  page: PageDetail;
  canRestore: boolean;
  onError: (message: string | null) => void;
}) {
  const { api } = useBrandApi('content');
  const queryClient = useQueryClient();
  const list = useQuery({
    queryKey: ['content', brandId, 'revisions', page.id, page.updatedAt],
    queryFn: async () =>
      (await api.get<{ items: RevisionRow[] }>(`pages/${page.id}/revisions`)).items,
  });
  const restore = useMutation({
    mutationFn: (revision: number) => api.post(`pages/${page.id}/revisions/${revision}/restore`),
    onSuccess: async () => {
      onError(null);
      await queryClient.invalidateQueries({ queryKey: ['content', brandId] });
    },
    onError: (e) => onError(problemText(e)),
  });
  return (
    <Section title="Earlier publications">
      <DataTable
        caption="Earlier publications"
        rows={list.data}
        rowKey={(r) => String(r.revision)}
        loading={list.isPending}
        error={list.isError ? problemText(list.error) : null}
        empty="Not published yet."
        columns={[
          { id: 'n', header: 'Version', cell: (r) => r.revision },
          { id: 'at', header: 'Published', cell: (r) => formatDateTime(r.createdAt) },
          {
            id: 'live',
            header: 'State',
            cell: (r) => (r.live ? <StatusTag value="ACTIVE" label="Current" /> : ''),
          },
          {
            id: 'restore',
            header: 'Restore',
            hideHeader: true,
            className: 'text-end',
            cell: (r) =>
              canRestore && (
                <Button busy={restore.isPending} onClick={() => restore.mutate(r.revision)}>
                  Restore version {r.revision}
                </Button>
              ),
          },
        ]}
      />
    </Section>
  );
}
