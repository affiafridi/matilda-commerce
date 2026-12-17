'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DEFAULT_TITLE_TEMPLATES,
  type Organization,
  SEO_PAGE_TYPES,
  type SeoPageType,
  TEMPLATE_VARIABLES,
} from '@matilda/validation';
import { useState } from 'react';
import { MarketField, MediaField, useTargets } from '@/components/content/shared';
import { Checkbox, PageHeader, Section, SelectField, Toolbar } from '@/components/ui/kit';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { useCan } from '@/lib/auth';
import { LANGUAGES } from '@/lib/catalog';
import { problemText } from '@/lib/content';
import { NeedsBrand, useBrandApi, useBrandPlaces } from '@/lib/ops';

const TYPE_LABEL: Record<SeoPageType, string> = {
  HOME: 'Homepage',
  PRODUCT: 'Product',
  CATEGORY: 'Category',
  COLLECTION: 'Collection',
  PAGE: 'Page',
  BLOG_POST: 'Blog post',
};

interface Setting {
  language: string;
  titleTemplates: Partial<Record<SeoPageType, string>>;
  defaultDescription: string | null;
  organization: Organization | null;
  updatedAt: string;
}

export function SeoSettingsScreen() {
  const { brandId, ready, api } = useBrandApi('seo');
  const [marketId, setMarketId] = useState<string | null>(null);
  const [language, setLanguage] = useState('en');
  const [saved, setSaved] = useState(false);
  const settings = useQuery({
    queryKey: ['seo', brandId, 'settings', marketId],
    enabled: !!brandId,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnMount: 'always',
    queryFn: async () =>
      (await api.get<{ items: Setting[] }>(`settings${marketId ? `?marketId=${marketId}` : ''}`))
        .items,
  });
  const current = settings.data?.find((s) => s.language === language);
  return (
    <>
      <PageHeader
        title="Search settings"
        lede="How the website's pages appear in Google and when shared: page titles, the fallback description, and the business details search engines show."
      />
      {!brandId ? (
        <NeedsBrand ready={ready} what="Search settings" />
      ) : (
        <>
          <Toolbar>
            <MarketField
              value={marketId}
              onChange={(v) => {
                setSaved(false);
                setMarketId(v);
              }}
            />
            <SelectField
              compact
              label="Language"
              value={language}
              onChange={(e) => {
                setSaved(false);
                setLanguage(e.target.value);
              }}
            >
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name}
                </option>
              ))}
            </SelectField>
          </Toolbar>
          {settings.isError && <Alert tone="danger">{problemText(settings.error)}</Alert>}
          {saved && (
            <Alert tone="ok" className="mb-4">
              Search settings saved.
            </Alert>
          )}
          {settings.data && (
            <SettingsForm
              key={`${brandId}:${marketId}:${language}:${current?.updatedAt}`}
              brandId={brandId}
              marketId={marketId}
              language={language}
              current={current}
              onSaved={() => setSaved(true)}
            />
          )}
        </>
      )}
    </>
  );
}

function SettingsForm({
  brandId,
  marketId,
  language,
  current,
  onSaved,
}: {
  brandId: string;
  marketId: string | null;
  language: string;
  current: Setting | undefined;
  /** The screen shows the confirmation: this form is rebuilt after every save. */
  onSaved: () => void;
}) {
  const { api } = useBrandApi('seo');
  const queryClient = useQueryClient();
  const canEdit = useCan('seo.edit');
  const { media } = useTargets(brandId);
  const { branches } = useBrandPlaces();
  const org = current?.organization;
  const [templates, setTemplates] = useState<Partial<Record<SeoPageType, string>>>(
    current?.titleTemplates ?? {},
  );
  const [description, setDescription] = useState(current?.defaultDescription ?? '');
  const [name, setName] = useState(org?.name ?? '');
  const [phone, setPhone] = useState(org?.phone ?? '');
  const [email, setEmail] = useState(org?.email ?? '');
  const [sameAs, setSameAs] = useState((org?.sameAs ?? []).join('\n'));
  const [logo, setLogo] = useState(org?.logoMediaId ?? '');
  const [branchIds, setBranchIds] = useState(org?.localBusinessBranchIds ?? []);
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: () => {
      const links = sameAs.split(/\s+/).filter(Boolean);
      const organization = {
        ...(name.trim() && { name: name.trim() }),
        ...(phone.trim() && { phone: phone.trim() }),
        ...(email.trim() && { email: email.trim() }),
        ...(logo && { logoMediaId: logo }),
        ...(links.length && { sameAs: links }),
        ...(branchIds.length && { localBusinessBranchIds: branchIds }),
      };
      return api.put(`settings/${language}${marketId ? `?marketId=${marketId}` : ''}`, {
        titleTemplates: Object.fromEntries(Object.entries(templates).filter(([, v]) => v.trim())),
        defaultDescription: description.trim() || null,
        organization: Object.keys(organization).length ? organization : null,
        baseUpdatedAt: current?.updatedAt ?? null,
      });
    },
    onSuccess: async () => {
      setError(null);
      onSaved();
      await queryClient.invalidateQueries({ queryKey: ['seo', brandId] });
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
      <Section
        title="Title patterns"
        description="The title shown in the browser tab and in Google results. Words in curly brackets are filled in for each page, for example {name}. Leave a field empty to use the pattern shown in grey."
      >
        <div className="grid items-start gap-4 sm:grid-cols-2 [&>*]:!mt-0">
          {SEO_PAGE_TYPES.map((type) => (
            <TextField
              key={type}
              label={`${TYPE_LABEL[type]} title`}
              placeholder={DEFAULT_TITLE_TEMPLATES[type]}
              help={`May use ${TEMPLATE_VARIABLES[type].map((v) => `{${v}}`).join(' ')}`}
              disabled={!canEdit}
              value={templates[type] ?? ''}
              onChange={(e) => setTemplates({ ...templates, [type]: e.target.value })}
            />
          ))}
          <TextField
            label="Description used when a page has none"
            disabled={!canEdit}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
      </Section>
      <Section
        title="About the business"
        description="Search engines may show these details next to your results. Leave empty what you do not want published."
      >
        <div className="grid items-start gap-4 sm:grid-cols-2 [&>*]:!mt-0">
          <TextField
            label="Business name"
            disabled={!canEdit}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <TextField
            label="Phone"
            disabled={!canEdit}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          <TextField
            label="Email"
            type="email"
            disabled={!canEdit}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <label className="mt-4 block text-[13px] font-medium">
          Profile addresses (one per line, https only)
          <textarea
            rows={3}
            disabled={!canEdit}
            value={sameAs}
            onChange={(e) => setSameAs(e.target.value)}
            className="mt-1 w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-sm font-normal disabled:bg-sunken"
          />
        </label>
        <MediaField
          brandId={brandId}
          label="Logo"
          empty="No logo"
          value={logo}
          media={media}
          disabled={!canEdit}
          onChange={setLogo}
        />
        <fieldset className="mt-4">
          <legend className="text-[13px] font-medium">
            Branches whose address may be published
          </legend>
          {branches.length === 0 && <p className="text-xs text-muted">No branches to choose.</p>}
          {branches.map((b) => (
            <Checkbox
              key={b.id}
              label={b.name}
              disabled={!canEdit}
              checked={branchIds.includes(b.id)}
              onChange={(e) =>
                setBranchIds(
                  e.target.checked ? [...branchIds, b.id] : branchIds.filter((id) => id !== b.id),
                )
              }
            />
          ))}
        </fieldset>
      </Section>
      {canEdit && (
        <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
          Save search settings
        </Button>
      )}
    </>
  );
}
