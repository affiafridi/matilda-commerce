'use client';

import { ApiError } from '@matilda/api-client';
import { Clock, Lock, TriangleAlert, WifiOff } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Button, cx } from './ui/primitives';

export interface Problem {
  kind: 'offline' | 'failed' | 'denied' | 'refused' | 'signedOut';
  message: string;
  reference?: string;
}

const LOOK = {
  offline: { title: 'Can’t reach the server', icon: WifiOff, tone: 'bg-danger-bg text-danger' },
  failed: { title: 'Something went wrong', icon: TriangleAlert, tone: 'bg-danger-bg text-danger' },
  denied: { title: 'You can’t do this', icon: Lock, tone: 'bg-sunken text-ink-2' },
  refused: { title: 'Not saved', icon: TriangleAlert, tone: 'bg-warn-bg text-warn' },
  signedOut: { title: 'You’ve been signed out', icon: Clock, tone: 'bg-sunken text-ink-2' },
};

/** What a failed request means for the person at the screen. */
export function problemOf(error: unknown): Problem {
  const offline: Problem = {
    kind: 'offline',
    message: 'Check your connection and try again. What you typed is still on the page.',
  };
  if (!(error instanceof ApiError)) return offline;
  // A server fault without the API's own error body is the proxy saying the API is not running.
  if (error.status >= 500 && !error.body?.code) return offline;
  const reference = error.body?.requestId;
  if (error.status >= 500) {
    return { kind: 'failed', message: 'The server could not do that. Try again.', reference };
  }
  if (error.status === 403) {
    return { kind: 'denied', message: 'Your role does not allow it. Ask an administrator.' };
  }
  return { kind: 'refused', message: error.message, reference };
}

/** A small centred popup for anything that stopped the person's action. */
export function ProblemDialog({
  problem,
  onClose,
  onRetry,
}: {
  problem: Problem | null;
  onClose: () => void;
  onRetry: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (problem && !dialog.open) dialog.showModal();
    else if (!problem && dialog.open) dialog.close();
  }, [problem]);
  const look = problem && LOOK[problem.kind];
  const retry = problem?.kind === 'offline' || problem?.kind === 'failed';
  return (
    <dialog
      ref={ref}
      role="alertdialog"
      aria-labelledby="problem-title"
      aria-describedby="problem-text"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-auto w-[380px] max-w-[calc(100vw-2rem)] rounded-xl border border-line bg-surface p-6 text-center text-ink shadow-pop"
    >
      {problem && look && (
        <>
          <span
            aria-hidden
            className={cx('mx-auto mb-3 grid size-11 place-items-center rounded-full', look.tone)}
          >
            <look.icon size={20} />
          </span>
          <h2 id="problem-title" className="text-base font-semibold">
            {look.title}
          </h2>
          <p id="problem-text" className="mt-1.5 text-[13px] text-muted">
            {problem.message}
          </p>
          {problem.reference && (
            <p className="mt-2 break-all text-xs text-muted">Reference {problem.reference}</p>
          )}
          <div className="mt-5 flex gap-2 [&>*]:flex-1 [&>*]:justify-center">
            {retry && <Button onClick={onClose}>Close</Button>}
            <Button variant="primary" autoFocus onClick={retry ? onRetry : onClose}>
              {retry ? 'Try again' : problem.kind === 'refused' ? 'Go back and fix' : 'OK'}
            </Button>
          </div>
        </>
      )}
    </dialog>
  );
}
