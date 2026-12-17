'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BANNER_PLACEMENTS, type BannerPlacement } from '@matilda/validation';
import { useState } from 'react';
import {
  DataTable,
  Drawer,
  PageHeader,
  SelectField,
  StatusTag,
  Toolbar,
} from '@/components/ui/kit';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { useCan } from '@/lib/auth';
import { fromLocalInput, mediaUrl, toLocalInput } from '@/lib/catalog';
import { type Banner, PLACEMENT_LABEL, problemText } from '@/lib/content';
import { NeedsBrand, toInt, useBrandApi, useBrandPlaces } from '@/lib/ops';
import {
  Bilingual,
  LinkField,
  MarketField,
  MediaField,
  draftOfLink,
  linkOfDraft,
  useTargets,
} from './shared';

const headingOf = (b: Banner) =>
  b.translations.find((t) => t.language === 'en')?.heading ?? 'Banner without heading';

export function BannersScreen() {
  const { brandId, ready, api } = useBrandApi('content');
  const canEdit = useCan('cms.edit');
  const { markets } = useBrandPlaces();
  const [placement, setPlacement] = useState('');
  const [editing, setEditing] = useState<Banner | 'new' | null>(null);
  const list = useQuery({
    queryKey: ['content', brandId, 'banners', placement],
    enabled: !!brandId,
    queryFn: async () =>
      (await api.get<{ items: Banner[] }>(`banners${placement ? `?placement=${placement}` : ''}`))
        .items,
  });
  return (
    <>
      <PageHeader
        title="Banners"
        lede="Pictures and short messages on the website: the big homepage picture, homepage strips, the top of category pages and the announcement bar. Only published banners within their dates show."
        actions={
          canEdit &&
          brandId && (
            <Button variant="primary" onClick={() => setEditing('new')}>
              Add banner
            </Button>
          )
        }
      />
      {!brandId ? (
        <NeedsBrand ready={ready} what="Banners" />
      ) : (
        <>
          <Toolbar>
            <SelectField
              compact
              label="Place"
              value={placement}
              onChange={(e) => setPlacement(e.target.value)}
            >
              <option value="">All</option>
              {BANNER_PLACEMENTS.map((p) => (
                <option key={p} value={p}>
                  {PLACEMENT_LABEL[p]}
                </option>
              ))}
            </SelectField>
          </Toolbar>
          <DataTable
            caption="Banners"
            rows={list.data}
            rowKey={(b) => b.id}
            loading={list.isPending}
            error={list.isError ? problemText(list.error) : null}
            onRetry={() => void list.refetch()}
            empty="No banners yet."
            columns={[
              {
                id: 'banner',
                header: 'Banner',
                cell: (b) => (
                  <button
                    type="button"
                    onClick={() => setEditing(b)}
                    className="flex items-center gap-2 py-1 text-start font-medium underline-offset-2 hover:underline"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- served by the API */}
                    <img
                      src={mediaUrl(brandId, b.mediaId, 'thumbnail')}
                      alt=""
                      className="size-8 rounded-sm border border-line object-cover"
                    />
                    {headingOf(b)}
                  </button>
                ),
              },
              { id: 'place', header: 'Place', cell: (b) => PLACEMENT_LABEL[b.placement] },
              {
                id: 'market',
                header: 'Market',
                cell: (b) =>
                  b.marketId
                    ? (markets.find((m) => m.id === b.marketId)?.country.name ?? 'One market')
                    : 'All markets',
              },
              { id: 'priority', header: 'Priority', cell: (b) => b.priority },
              {
                id: 'status',
                header: 'Status',
                cell: (b) => (
                  <>
                    <StatusTag value={b.status} />
                    {b.status === 'PUBLISHED' && (
                      <span className="ms-2 text-xs text-muted">
                        {b.live ? 'Showing now' : 'Outside its dates'}
                      </span>
                    )}
                  </>
                ),
              },
            ]}
          />
        </>
      )}
      {editing !== null && brandId && (
        <BannerDrawer
          brandId={brandId}
          banner={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

function BannerDrawer({
  brandId,
  banner,
  onClose,
}: {
  brandId: string;
  banner: Banner | null;
  onClose: () => void;
}) {
  const { api } = useBrandApi('content');
  const queryClient = useQueryClient();
  const targets = useTargets(brandId);
  const mayEdit = useCan('cms.edit');
  const canPublish = useCan('cms.publish');
  // A banner that visitors can see is changed only by someone allowed to publish.
  const canEdit =
    mayEdit && banner?.status !== 'ARCHIVED' && (banner?.status !== 'PUBLISHED' || canPublish);

  const of = (language: string) => banner?.translations.find((t) => t.language === language);
  const words = (key: 'heading' | 'subheading' | 'linkLabel') => ({
    en: of('en')?.[key] ?? '',
    ar: of('ar')?.[key] ?? '',
  });
  const [heading, setHeading] = useState(() => words('heading'));
  const [subheading, setSubheading] = useState(() => words('subheading'));
  const [linkLabel, setLinkLabel] = useState(() => words('linkLabel'));
  const [placement, setPlacement] = useState<BannerPlacement>(banner?.placement ?? 'HOME_HERO');
  const [marketId, setMarketId] = useState(banner?.marketId ?? null);
  const [mediaId, setMediaId] = useState(banner?.mediaId ?? '');
  const [mobileMediaId, setMobileMediaId] = useState(banner?.mobileMediaId ?? '');
  const [link, setLink] = useState(() => draftOfLink(banner?.link));
  const [priority, setPriority] = useState(String(banner?.priority ?? 0));
  const [startsAt, setStartsAt] = useState(toLocalInput(banner?.startsAt));
  const [endsAt, setEndsAt] = useState(toLocalInput(banner?.endsAt));
  const [error, setError] = useState<string | null>(null);

  const done = async () => {
    await queryClient.invalidateQueries({ queryKey: ['content', brandId] });
    onClose();
  };
  const save = useMutation({
    mutationFn: () => {
      const order = toInt(priority);
      if (!mediaId) throw new Error('Choose a picture.');
      if (order === null) throw new Error('Priority is a whole number.');
      const translation = (language: 'en' | 'ar') => ({
        language,
        heading: heading[language].trim() || null,
        subheading: subheading[language].trim() || null,
        linkLabel: linkLabel[language].trim() || null,
      });
      const ar = translation('ar');
      const body = {
        placement,
        marketId,
        translations: [
          translation('en'),
          ...(ar.heading || ar.subheading || ar.linkLabel ? [ar] : []),
          ...(banner?.translations.filter((t) => t.language !== 'en' && t.language !== 'ar') ?? []),
        ],
        mediaId,
        mobileMediaId: mobileMediaId || null,
        link: linkOfDraft(link) ?? null,
        priority: order,
        startsAt: fromLocalInput(startsAt),
        endsAt: fromLocalInput(endsAt),
      };
      return banner ? api.patch(`banners/${banner.id}`, body) : api.post('banners', body);
    },
    onSuccess: done,
    onError: (e) => setError(problemText(e)),
  });
  const act = useMutation({
    mutationFn: (action: string) => api.post(`banners/${banner!.id}/${action}`),
    onSuccess: done,
    onError: (e) => setError(problemText(e)),
  });
  const actions: Array<[string, string]> = !banner
    ? []
    : banner.status === 'ARCHIVED'
      ? [['reopen', 'Reopen']]
      : [
          banner.status === 'PUBLISHED' ? ['unpublish', 'Take offline'] : ['publish', 'Publish'],
          ['archive', 'Archive'],
        ];

  return (
    <Drawer
      open
      title={banner ? 'Edit banner' : 'Add banner'}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{canEdit ? 'Cancel' : 'Close'}</Button>
          {canEdit && (
            <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
              Save banner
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
      {banner?.status === 'PUBLISHED' && canEdit && (
        <Alert tone="warn" className="mb-4">
          This banner is published. Saving changes what visitors see.
        </Alert>
      )}
      <SelectField
        label="Place"
        value={placement}
        disabled={!canEdit}
        onChange={(e) => setPlacement(e.target.value as BannerPlacement)}
      >
        {BANNER_PLACEMENTS.map((p) => (
          <option key={p} value={p}>
            {PLACEMENT_LABEL[p]}
          </option>
        ))}
      </SelectField>
      <MarketField value={marketId} disabled={!canEdit} onChange={setMarketId} />
      <Bilingual label="Heading" {...heading} disabled={!canEdit} onChange={setHeading} />
      <Bilingual label="Line below" {...subheading} disabled={!canEdit} onChange={setSubheading} />
      <MediaField
        brandId={brandId}
        label="Picture"
        value={mediaId}
        media={targets.media}
        disabled={!canEdit}
        onChange={setMediaId}
      />
      <MediaField
        brandId={brandId}
        label="Picture for phones (optional)"
        empty="Use the main picture"
        value={mobileMediaId}
        media={targets.media}
        disabled={!canEdit}
        onChange={setMobileMediaId}
      />
      <LinkField
        label="Link"
        value={link}
        targets={targets}
        disabled={!canEdit}
        onChange={setLink}
      />
      <Bilingual label="Link text" {...linkLabel} disabled={!canEdit} onChange={setLinkLabel} />
      <TextField
        label="Priority"
        inputMode="numeric"
        disabled={!canEdit}
        value={priority}
        onChange={(e) => setPriority(e.target.value)}
      />
      <TextField
        label="Show from (optional)"
        type="datetime-local"
        disabled={!canEdit}
        value={startsAt}
        onChange={(e) => setStartsAt(e.target.value)}
      />
      <TextField
        label="Show until (optional)"
        type="datetime-local"
        disabled={!canEdit}
        value={endsAt}
        onChange={(e) => setEndsAt(e.target.value)}
      />
      {banner && canPublish && (
        <div className="mt-6 border-t border-line pt-4">
          <p className="mb-2 flex items-center gap-2 text-[13px]">
            Status <StatusTag value={banner.status} />
          </p>
          <div className="flex gap-2">
            {actions.map(([action, label]) => (
              <Button key={action} busy={act.isPending} onClick={() => act.mutate(action)}>
                {label}
              </Button>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted">
            These act on the saved banner, not on unsaved changes above.
          </p>
        </div>
      )}
    </Drawer>
  );
}
