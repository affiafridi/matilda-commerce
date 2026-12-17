'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MENU_LOCATIONS, type MenuItem, type MenuLocation } from '@matilda/validation';
import { useState } from 'react';
import { PageHeader, SelectField, Toolbar } from '@/components/ui/kit';
import { Alert, Button } from '@/components/ui/primitives';
import { useCan } from '@/lib/auth';
import { local, moved, problemText } from '@/lib/content';
import { NeedsBrand, useBrandApi } from '@/lib/ops';
import {
  Bilingual,
  LinkField,
  type LinkDraft,
  MarketField,
  OrderButtons,
  type Targets,
  draftOfLink,
  linkOfDraft,
  useTargets,
} from './shared';

const LOCATION_LABEL: Record<MenuLocation, string> = {
  HEADER: 'Header',
  FOOTER: 'Footer',
  MOBILE: 'Phone menu',
};
const LEVELS = 3;

interface MenuView {
  items: MenuItem[];
  publishedAt: string | null;
  updatedAt: string | null;
  hasUnpublishedChanges: boolean;
}

interface Entry {
  key: number;
  en: string;
  ar: string;
  link: LinkDraft;
  children: Entry[];
}

let nextKey = 0;
type Saved = { label: { en: string; ar?: string }; link?: MenuItem['link']; children?: Saved[] };
const toEntry = (item: Saved): Entry => ({
  key: ++nextKey,
  en: item.label.en,
  ar: item.label.ar ?? '',
  link: draftOfLink(item.link),
  children: (item.children ?? []).map(toEntry),
});
const blank = (): Entry => ({ key: ++nextKey, en: '', ar: '', link: null, children: [] });
const toItem = (e: Entry, depth: number): Saved => ({
  label: local(e.en, e.ar),
  link: linkOfDraft(e.link),
  // The deepest level has no list below it.
  ...(depth < LEVELS && { children: e.children.map((c) => toItem(c, depth + 1)) }),
});

export function MenusScreen() {
  const { brandId, ready, api } = useBrandApi('content');
  const [location, setLocation] = useState<MenuLocation>('HEADER');
  const [marketId, setMarketId] = useState<string | null>(null);
  const query = marketId ? `?marketId=${marketId}` : '';
  const menu = useQuery({
    queryKey: ['content', brandId, 'menu', location, marketId],
    enabled: !!brandId,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnMount: 'always',
    queryFn: () => api.get<MenuView>(`menus/${location}${query}`),
  });
  return (
    <>
      <PageHeader
        title="Menus and footer"
        lede="The links at the top of the website, in the footer and in the phone menu. Choose a place, edit the entries, save, then press Publish menu so visitors see it."
      />
      {!brandId ? (
        <NeedsBrand ready={ready} what="Menus" />
      ) : (
        <>
          <Toolbar>
            <SelectField
              compact
              label="Place"
              value={location}
              onChange={(e) => setLocation(e.target.value as MenuLocation)}
            >
              {MENU_LOCATIONS.map((l) => (
                <option key={l} value={l}>
                  {LOCATION_LABEL[l]}
                </option>
              ))}
            </SelectField>
            <MarketField value={marketId} onChange={setMarketId} />
          </Toolbar>
          {menu.isError && <Alert tone="danger">{problemText(menu.error)}</Alert>}
          {menu.data && (
            <Editor
              key={`${brandId}:${location}:${marketId}:${menu.data.updatedAt}:${menu.data.publishedAt}`}
              brandId={brandId}
              menu={menu.data}
              location={location}
              query={query}
            />
          )}
        </>
      )}
    </>
  );
}

function Editor({
  brandId,
  menu,
  location,
  query,
}: {
  brandId: string;
  menu: MenuView;
  location: MenuLocation;
  query: string;
}) {
  const { api } = useBrandApi('content');
  const queryClient = useQueryClient();
  const targets = useTargets(brandId);
  const canEdit = useCan('cms.edit');
  const canPublish = useCan('cms.publish');
  const [entries, setEntries] = useState(() => menu.items.map(toEntry));
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useMutation({
    mutationFn: (action: 'save' | 'publish' | 'unpublish') =>
      action === 'save'
        ? api.put(`menus/${location}${query}`, {
            items: entries.map((e) => toItem(e, 1)),
            baseUpdatedAt: menu.updatedAt,
          })
        : api.post(`menus/${location}/${action}${query}`),
    onSuccess: async () => {
      setError(null);
      await queryClient.invalidateQueries({ queryKey: ['content', brandId, 'menu'] });
    },
    onError: (e) => setError(problemText(e)),
  });

  return (
    <>
      {error && (
        <Alert tone="danger" className="mb-4">
          {error}
        </Alert>
      )}
      <p className="mb-3 text-[13px] text-muted" role="status">
        {dirty
          ? 'You have changes that are not saved yet.'
          : !menu.publishedAt
            ? 'Not published: visitors do not see this menu.'
            : menu.hasUnpublishedChanges
              ? 'Saved changes are waiting to be published.'
              : 'Published and up to date.'}
      </p>
      <Entries
        entries={entries}
        depth={1}
        path=""
        targets={targets}
        disabled={!canEdit}
        onChange={(next) => {
          setEntries(next);
          setDirty(true);
        }}
      />
      <div className="mt-6 flex flex-wrap gap-2 border-t border-line pt-4">
        {canEdit && (
          <Button disabled={!dirty} busy={run.isPending} onClick={() => run.mutate('save')}>
            Save menu
          </Button>
        )}
        {canPublish && (
          <Button
            variant="primary"
            disabled={dirty || !menu.updatedAt || !menu.hasUnpublishedChanges}
            onClick={() => run.mutate('publish')}
          >
            Publish menu
          </Button>
        )}
        {canPublish && menu.publishedAt && (
          <Button disabled={dirty} onClick={() => run.mutate('unpublish')}>
            Take offline
          </Button>
        )}
      </div>
    </>
  );
}

function Entries({
  entries,
  depth,
  path,
  targets,
  disabled,
  onChange,
}: {
  entries: Entry[];
  depth: number;
  path: string;
  targets: Targets;
  disabled: boolean;
  onChange: (next: Entry[]) => void;
}) {
  const set = (index: number, entry: Entry) =>
    onChange(entries.map((e, i) => (i === index ? entry : e)));
  return (
    <>
      <ol className="space-y-3">
        {entries.map((entry, i) => {
          const number = `${path}${i + 1}`;
          return (
            <li key={entry.key} aria-label={`Entry ${number}`}>
              <div className="rounded-md border border-line bg-surface p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-muted">Entry {number}</span>
                  <OrderButtons
                    what={`entry ${number}`}
                    index={i}
                    count={entries.length}
                    disabled={disabled}
                    onMove={(by) => onChange(moved(entries, i, by))}
                    onRemove={() => onChange(entries.filter((_, n) => n !== i))}
                  />
                </div>
                <Bilingual
                  label="Label"
                  en={entry.en}
                  ar={entry.ar}
                  disabled={disabled}
                  onChange={(label) => set(i, { ...entry, ...label })}
                />
                <LinkField
                  label="Link"
                  value={entry.link}
                  targets={targets}
                  disabled={disabled}
                  onChange={(link) => set(i, { ...entry, link })}
                />
                {depth < LEVELS && (
                  <div className="mt-3 border-s-2 border-line ps-3">
                    <Entries
                      entries={entry.children}
                      depth={depth + 1}
                      path={`${number}.`}
                      targets={targets}
                      disabled={disabled}
                      onChange={(children) => set(i, { ...entry, children })}
                    />
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {!disabled && entries.length < (depth === 1 ? 30 : 20) && (
        <Button className="mt-2" onClick={() => onChange([...entries, blank()])}>
          {depth === 1 ? 'Add entry' : `Add entry below ${path.slice(0, -1)}`}
        </Button>
      )}
    </>
  );
}
