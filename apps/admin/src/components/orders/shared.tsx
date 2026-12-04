'use client';

import { useQuery } from '@tanstack/react-query';
import { type TextareaHTMLAttributes, forwardRef, useId, useMemo, useState } from 'react';
import { Drawer } from '@/components/ui/kit';
import { Alert, Button, cx } from '@/components/ui/primitives';
import { errorMessage } from '@/lib/auth';
import { http } from '@/lib/http';
import type { Page, StaffMember } from '@/lib/types';

interface AreaProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'> {
  label: string;
  error?: string | undefined;
  help?: string | undefined;
}

/** Labelled multi-line input with the same label, help and error wiring as TextField. */
export const TextAreaField = forwardRef<HTMLTextAreaElement, AreaProps>(function TextAreaField(
  { label, error, help, className, rows = 4, ...rest },
  ref,
) {
  const id = useId();
  const describedBy = [error ? `${id}-err` : null, help ? `${id}-help` : null]
    .filter(Boolean)
    .join(' ');
  return (
    <div className="mt-4 first:mt-0">
      <label htmlFor={id} className="mb-1 block text-[13px] font-medium text-ink">
        {label}
      </label>
      <textarea
        ref={ref}
        id={id}
        rows={rows}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        className={cx(
          'w-full rounded-md border bg-surface px-3 py-2 text-sm text-ink placeholder:text-muted disabled:bg-sunken disabled:text-muted',
          error ? 'border-danger' : 'border-line-strong',
          className,
        )}
        {...rest}
      />
      {help && (
        <p id={`${id}-help`} className="mt-1 text-xs text-muted">
          {help}
        </p>
      )}
      {error && (
        <p id={`${id}-err`} className="mt-1 text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
});

/**
 * A drawer that asks for a written reason and then runs one action. Everything that changes an order
 * on the staff's word (hold, resume, cancel, refund, reject) goes through this, so the reason is
 * always asked for the same way. The drawer is remounted for each opening, so nothing is carried over.
 */
export function ReasonDrawer({
  open,
  title,
  intro,
  label = 'Reason',
  help,
  submitLabel,
  danger = false,
  extra,
  onClose,
  onSubmit,
}: {
  open: boolean;
  title: string;
  intro?: string;
  label?: string;
  help?: string;
  submitLabel: string;
  danger?: boolean;
  /** Additional fields shown above the reason; they validate themselves in `onSubmit`. */
  extra?: React.ReactNode;
  onClose: () => void;
  onSubmit: (reason: string) => Promise<unknown>;
}) {
  return (
    <Drawer open={open} title={title} onClose={onClose}>
      {open && (
        <ReasonForm
          intro={intro}
          label={label}
          help={help}
          submitLabel={submitLabel}
          danger={danger}
          extra={extra}
          onClose={onClose}
          onSubmit={onSubmit}
        />
      )}
    </Drawer>
  );
}

function ReasonForm({
  intro,
  label,
  help,
  submitLabel,
  danger,
  extra,
  onClose,
  onSubmit,
}: {
  intro: string | undefined;
  label: string;
  help: string | undefined;
  submitLabel: string;
  danger: boolean;
  extra: React.ReactNode;
  onClose: () => void;
  onSubmit: (reason: string) => Promise<unknown>;
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (reason.trim().length < 3) {
      setError('Write a reason of at least a few words.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmit(reason.trim());
      onClose();
    } catch (e) {
      setError(e instanceof Error && !('status' in e) ? e.message : errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {intro && <p className="mb-4 text-[13px] text-muted">{intro}</p>}
      {error && (
        <Alert tone="danger" className="mb-4">
          {error}
        </Alert>
      )}
      {extra}
      <TextAreaField
        label={label}
        help={help ?? 'Kept with your name on the order history.'}
        value={reason}
        rows={3}
        onChange={(e) => setReason(e.target.value)}
      />
      <div className="mt-5 flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant={danger ? 'danger' : 'primary'} busy={busy}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

/** Staff names for showing who did something; falls back to a short id when the list is not allowed. */
export function useStaffNames() {
  const query = useQuery({
    queryKey: ['admin', 'staff', 'names'],
    retry: false,
    staleTime: 5 * 60_000,
    queryFn: () => http.get<Page<StaffMember>>('/admin/staff?page=1&pageSize=100'),
  });
  const names = useMemo(
    () => new Map((query.data?.items ?? []).map((s) => [s.id, s.fullName])),
    [query.data],
  );
  return {
    staff: query.data?.items ?? [],
    nameOf: (id: string | null | undefined) =>
      id ? (names.get(id) ?? `Staff ${id.slice(0, 8)}`) : '—',
  };
}
