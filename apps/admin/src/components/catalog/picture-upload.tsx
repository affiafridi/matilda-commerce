'use client';

import { useCallback } from 'react';
import { type MediaAsset, useCatalog } from '@/lib/catalog';
import { prepareImage } from '@/lib/shrink-image';

/** Where one picture upload has got to. */
export type UploadStage =
  { step: 'preparing' } | { step: 'uploading'; sent: number } | { step: 'optimising' };

/**
 * Sends one picture to the library: large photos are first made smaller in the browser, then the
 * upload reports its progress, then the server makes the WebP and AVIF sizes ("optimising").
 */
export function useSendPicture() {
  const { api } = useCatalog();
  return useCallback(
    async (
      file: File,
      fields: Record<string, string>,
      onStage: (stage: UploadStage) => void,
    ): Promise<MediaAsset> => {
      onStage({ step: 'preparing' });
      const ready = await prepareImage(file);
      const form = new FormData();
      form.append('file', ready, ready.name);
      for (const [name, value] of Object.entries(fields)) form.append(name, value);
      onStage({ step: 'uploading', sent: 0 });
      return api.upload<MediaAsset>('media', form, (sent) =>
        onStage(sent >= 1 ? { step: 'optimising' } : { step: 'uploading', sent }),
      );
    },
    [api],
  );
}

const WORDS = {
  preparing: 'Getting the photo ready…',
  uploading: 'Uploading…',
  optimising: 'Optimising for the shop…',
} as const;

/**
 * A slim bar under an upload: how much is sent, then that the server is finishing it. `name` (the
 * file) is for screen readers, where several uploads are listed; sighted people see it beside.
 */
export function UploadProgress({ stage, name }: { stage: UploadStage | null; name?: string }) {
  if (!stage) return null;
  const percent =
    stage.step === 'uploading'
      ? Math.round(stage.sent * 100)
      : stage.step === 'optimising'
        ? 100
        : 0;
  const words = WORDS[stage.step];
  return (
    <div className="mt-2">
      <div className="flex items-baseline justify-between gap-3 text-xs text-muted">
        <span aria-live="polite">{words}</span>
        {stage.step === 'uploading' && <span className="tabular">{percent}%</span>}
      </div>
      <div
        role="progressbar"
        aria-label={name ? `Upload of ${name}` : 'Upload'}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={stage.step === 'preparing' ? undefined : percent}
        aria-valuetext={stage.step === 'uploading' ? `${words} ${percent}%` : words}
        className="mt-1 h-1 overflow-hidden rounded-sm bg-sunken"
      >
        <div
          className={
            stage.step === 'uploading'
              ? 'h-full bg-ink motion-safe:transition-[width] motion-safe:duration-200'
              : 'h-full w-full bg-ink/40 motion-safe:animate-pulse'
          }
          style={stage.step === 'uploading' ? { width: `${percent}%` } : undefined}
        />
      </div>
    </div>
  );
}
