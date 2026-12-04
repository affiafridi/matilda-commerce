'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SeoEntity } from '@matilda/validation';
import { useState } from 'react';
import { MediaField, useTargets } from '@/components/content/shared';
import { Checkbox, Drawer, SelectField } from '@/components/ui/kit';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { useCan } from '@/lib/auth';
import { LANGUAGES } from '@/lib/catalog';
import { problemText } from '@/lib/content';
import { useBrandApi } from '@/lib/ops';

interface Override {
  language: string;
  canonicalPath: string | null;
  noIndex: boolean;
  noFollow: boolean;
  imageMediaId: string | null;
}

/** How search engines and social sites treat one product, category, collection or page. */
export function OverrideDrawer({
  entity,
  id,
  name,
  onClose,
}: {
  entity: SeoEntity;
  id: string;
  name: string;
  onClose: () => void;
}) {
  const { brandId, api } = useBrandApi('seo');
  const [language, setLanguage] = useState('en');
  const saved = useQuery({
    queryKey: ['seo', brandId, 'override', entity, id],
    refetchOnMount: 'always',
    queryFn: async () => (await api.get<{ items: Override[] }>(`overrides/${entity}/${id}`)).items,
  });
  return (
    <Drawer open title={`Search options: ${name}`} onClose={onClose}>
      <SelectField label="Language" value={language} onChange={(e) => setLanguage(e.target.value)}>
        {LANGUAGES.map((l) => (
          <option key={l.code} value={l.code}>
            {l.name}
          </option>
        ))}
      </SelectField>
      {saved.isError && <Alert tone="danger">{problemText(saved.error)}</Alert>}
      {saved.data && brandId && (
        <OverrideForm
          key={`${language}:${saved.dataUpdatedAt}`}
          brandId={brandId}
          path={`overrides/${entity}/${id}/${language}`}
          current={saved.data.find((o) => o.language === language)}
        />
      )}
    </Drawer>
  );
}

function OverrideForm({
  brandId,
  path,
  current,
}: {
  brandId: string;
  path: string;
  current: Override | undefined;
}) {
  const { api } = useBrandApi('seo');
  const queryClient = useQueryClient();
  const canEdit = useCan('seo.edit');
  const { media } = useTargets(brandId);
  const [canonicalPath, setCanonicalPath] = useState(current?.canonicalPath ?? '');
  const [noIndex, setNoIndex] = useState(current?.noIndex ?? false);
  const [noFollow, setNoFollow] = useState(current?.noFollow ?? false);
  const [imageMediaId, setImageMediaId] = useState(current?.imageMediaId ?? '');
  const [message, setMessage] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);
  const save = useMutation({
    mutationFn: () =>
      api.put(path, {
        canonicalPath: canonicalPath.trim() || null,
        noIndex,
        noFollow,
        imageMediaId: imageMediaId || null,
      }),
    onSuccess: async () => {
      setMessage({ tone: 'ok', text: 'Saved. It applies straight away.' });
      await queryClient.invalidateQueries({ queryKey: ['seo', brandId, 'issues'] });
    },
    onError: (e) => setMessage({ tone: 'danger', text: problemText(e) }),
  });
  return (
    <div className="mt-4">
      {message && (
        <Alert tone={message.tone} className="mb-4">
          {message.text}
        </Alert>
      )}
      <TextField
        label="Canonical address (optional)"
        help="Only when another page of this site should be indexed instead. Starts with /."
        disabled={!canEdit}
        value={canonicalPath}
        onChange={(e) => setCanonicalPath(e.target.value)}
      />
      <Checkbox
        label="Keep out of search results"
        checked={noIndex}
        disabled={!canEdit}
        onChange={(e) => setNoIndex(e.target.checked)}
      />
      <Checkbox
        label="Ask search engines not to follow its links"
        checked={noFollow}
        disabled={!canEdit}
        onChange={(e) => setNoFollow(e.target.checked)}
      />
      <MediaField
        brandId={brandId}
        label="Picture for social sharing"
        empty="Use the usual picture"
        value={imageMediaId}
        media={media}
        disabled={!canEdit}
        onChange={setImageMediaId}
      />
      {canEdit && (
        <Button
          variant="primary"
          className="mt-4"
          busy={save.isPending}
          onClick={() => save.mutate()}
        >
          Save search options
        </Button>
      )}
    </div>
  );
}
