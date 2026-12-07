'use client';

import { CircleHelp, Trash2 } from 'lucide-react';
import { type ReactNode, useEffect, useRef } from 'react';
import { Button, cx } from './primitives';

/** Modal confirmation on the native <dialog>: focus is trapped, Esc cancels, focus returns. */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  cancelLabel = 'Cancel',
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby="confirm-title"
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      className="m-auto w-[380px] max-w-[calc(100vw-2rem)] rounded-xl border border-line bg-surface p-6 text-center text-ink shadow-pop"
    >
      <span
        aria-hidden
        className={cx(
          'mx-auto mb-3 grid size-11 place-items-center rounded-full',
          danger ? 'bg-danger-bg text-danger' : 'bg-sunken text-ink-2',
        )}
      >
        {danger ? <Trash2 size={20} /> : <CircleHelp size={20} />}
      </span>
      <h2 id="confirm-title" className="text-base font-semibold">
        {title}
      </h2>
      <div className="mt-1.5 text-[13px] text-muted">{children}</div>
      <div className="mt-5 flex gap-2 [&>*]:flex-1 [&>*]:justify-center">
        <Button onClick={onCancel}>{cancelLabel}</Button>
        <Button variant={danger ? 'danger' : 'primary'} busy={busy} onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </dialog>
  );
}
