'use client';

import { Fragment, useEffect, useState } from 'react';

/** Seconds left until a moment; null on the server and once it has passed. */
function useSecondsLeft(until: string) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => {
      const s = Math.floor((new Date(until).getTime() - Date.now()) / 1000);
      setLeft(s > 0 ? s : null);
    };
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [until]);
  return left;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** "Order within 2h 14m for delivery today" in the header. */
export function Cutoff({ until, before, after }: { until: string; before: string; after: string }) {
  const left = useSecondsLeft(until);
  if (left === null) return null;
  return (
    <p className="cutoff">
      {before}{' '}
      <b>
        <bdi>
          {Math.floor(left / 3600)}h {pad(Math.floor((left % 3600) / 60))}m
        </bdi>
      </b>{' '}
      {after}
    </p>
  );
}

export function Clock({ until, label, units }: { until: string; label: string; units: string[] }) {
  const left = useSecondsLeft(until);
  const parts =
    left === null ? null : [Math.floor(left / 3600), Math.floor((left % 3600) / 60), left % 60];
  return (
    <div className="clock" role="timer" aria-label={label} dir="ltr">
      {units.map((unit, i) => (
        <Fragment key={unit}>
          {i > 0 && <em>:</em>}
          <span>
            <b>{parts ? pad(parts[i] ?? 0) : '--'}</b>
            <small>{unit}</small>
          </span>
        </Fragment>
      ))}
    </div>
  );
}
