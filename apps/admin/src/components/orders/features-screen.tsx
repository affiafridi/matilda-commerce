'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { PageHeader, Section } from '@/components/ui/kit';
import { Alert } from '@/components/ui/primitives';
import { errorMessage } from '@/lib/auth';
import { NeedsBrand, useBrandApi } from '@/lib/ops';

interface Feature {
  key: string;
  label: string;
  description: string;
  enabled: boolean;
}

/** Super Admin's switches: which storefront features are on for the chosen brand. */
export function FeaturesScreen() {
  const { brandId, ready, api } = useBrandApi('features');
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const key = ['features', brandId];

  const list = useQuery({
    queryKey: key,
    enabled: !!brandId,
    queryFn: () => api.get<{ items: Feature[] }>(''),
  });
  const change = useMutation({
    mutationFn: (v: { key: string; enabled: boolean }) =>
      api.put<{ items: Feature[] }>('', { features: [v] }),
    // The switch moves at once and goes back if the change is refused.
    onMutate: async (v) => {
      await queryClient.cancelQueries({ queryKey: key });
      const before = queryClient.getQueryData<{ items: Feature[] }>(key);
      queryClient.setQueryData<{ items: Feature[] }>(
        key,
        (d) =>
          d && { items: d.items.map((f) => (f.key === v.key ? { ...f, enabled: v.enabled } : f)) },
      );
      setError(null);
      return { before };
    },
    onError: (e, _v, ctx) => {
      if (ctx?.before) queryClient.setQueryData(key, ctx.before);
      setError(errorMessage(e));
    },
    onSuccess: (data, v) => {
      queryClient.setQueryData(key, data);
      const label = data.items.find((f) => f.key === v.key)?.label ?? 'Feature';
      setSaved(`${label} is now ${v.enabled ? 'on' : 'off'}.`);
    },
  });

  return (
    <>
      <PageHeader title="Features" />
      {!brandId ? (
        <NeedsBrand ready={ready} what="Feature switches" />
      ) : (
        <>
          <p className="mb-4 max-w-prose text-[13px] text-muted">
            Choose what the website of this brand offers. Switching a feature off hides it and stops
            it working; nothing is deleted, and switching it back on brings everything back. A
            change reaches the website within a minute.
          </p>
          {error && (
            <Alert tone="danger" className="mb-4">
              {error}
            </Alert>
          )}
          {saved && !error && (
            <Alert tone="ok" className="mb-4">
              {saved}
            </Alert>
          )}
          {list.isError && (
            <Alert tone="danger">
              {errorMessage(list.error, 'We could not load the features.')}
            </Alert>
          )}
          {list.data && (
            <Section title="Website features">
              <ul className="divide-y divide-line">
                {list.data.items.map((f) => (
                  <li
                    key={f.key}
                    className="flex items-start justify-between gap-6 py-3 first:pt-0 last:pb-0"
                  >
                    <div>
                      <p id={`feature-${f.key}`} className="text-sm font-medium text-ink">
                        {f.label}
                      </p>
                      <p className="mt-0.5 max-w-prose text-xs text-muted">{f.description}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="w-6 text-end text-xs text-muted" aria-hidden>
                        {f.enabled ? 'On' : 'Off'}
                      </span>
                      <input
                        type="checkbox"
                        role="switch"
                        aria-labelledby={`feature-${f.key}`}
                        checked={f.enabled}
                        disabled={change.isPending}
                        onChange={(e) => change.mutate({ key: f.key, enabled: e.target.checked })}
                        className="switch"
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </>
      )}
    </>
  );
}
