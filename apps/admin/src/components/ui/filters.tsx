'use client';

import { Check, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { type ReactNode, useId, useRef, useState } from 'react';
import { useDismiss } from '../shell/use-dismiss';
import { Button, FIELD_CONTROL, cx } from './primitives';

/** A filter button with a panel under it, kept inside the window. */
function FilterPopover({
  label,
  text,
  set,
  width,
  children,
}: {
  label: string;
  text: ReactNode;
  set: boolean;
  width: number;
  children: (close: () => void) => ReactNode;
}) {
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const root = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const close = () => setAt(null);
  useDismiss(!!at, root, trigger, close);
  const toggle = () => {
    if (at) return close();
    const box = trigger.current!.getBoundingClientRect();
    const wide = Math.min(width, window.innerWidth - 16);
    setAt({
      top: box.bottom + 6,
      left: Math.max(8, Math.min(box.left, window.innerWidth - wide - 8)),
    });
  };
  return (
    <span ref={root} className="inline-block">
      <button
        ref={trigger}
        id={`${id}-button`}
        type="button"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={!!at}
        aria-controls={at ? id : undefined}
        onClick={toggle}
        className={cx(
          'inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 text-[13px] font-medium hover:bg-hover',
          set ? 'border-ink bg-surface' : 'border-line-strong bg-surface text-ink-2',
        )}
      >
        {text}
        <ChevronDown size={13} aria-hidden className="text-muted" />
      </button>
      {at && (
        <div
          id={id}
          role="dialog"
          aria-label={label}
          style={{ ...at, width, maxWidth: 'calc(100vw - 16px)' }}
          className="fixed z-30 max-h-[70dvh] overflow-y-auto rounded-lg border border-line bg-surface text-ink shadow-pop"
        >
          {children(() => {
            setAt(null);
            // Back to the button, so keyboard users carry on from where they were.
            document.getElementById(`${id}-button`)?.focus();
          })}
        </div>
      )}
    </span>
  );
}

/** Pick one or several values. Several are kept as one comma-separated string. */
export function FilterMenu({
  label,
  value,
  options,
  multiple = false,
  onChange,
}: {
  label: string;
  value: string;
  options: Array<{ id: string; label: string }>;
  multiple?: boolean;
  onChange: (value: string) => void;
}) {
  const [search, setSearch] = useState('');
  const chosen = value ? value.split(',') : [];
  const first = options.find((o) => o.id === chosen[0]);
  const shown = options.filter((o) => o.label.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <FilterPopover
      label={`Filter by ${label.toLowerCase()}`}
      set={chosen.length > 0}
      width={240}
      text={
        <>
          {label}
          {chosen.length > 0 && (
            <strong className="font-semibold">
              : {chosen.length === 1 ? first?.label : `${chosen.length} chosen`}
            </strong>
          )}
        </>
      }
    >
      {(close) => (
        <>
          {options.length > 6 && (
            <div className="p-2">
              <input
                type="search"
                aria-label={`Search ${label.toLowerCase()}`}
                placeholder="Search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className={cx(FIELD_CONTROL, 'border-line-strong')}
              />
            </div>
          )}
          <ul className="py-1">
            {shown.map((o) => {
              const on = chosen.includes(o.id);
              return (
                <li key={o.id}>
                  <label className="relative flex items-center gap-2.5 px-3 py-1.5 text-[13px] hover:bg-hover has-[:focus-visible]:bg-hover">
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => {
                        if (multiple) {
                          onChange(
                            (on ? chosen.filter((c) => c !== o.id) : [...chosen, o.id]).join(','),
                          );
                        } else {
                          onChange(on ? '' : o.id);
                          close();
                        }
                      }}
                      className="absolute inset-0 m-0 cursor-pointer opacity-0"
                    />
                    <span
                      aria-hidden
                      className={cx(
                        'grid size-4 shrink-0 place-items-center rounded-sm border',
                        on ? 'border-ink bg-ink text-surface' : 'border-line-strong',
                      )}
                    >
                      {on && <Check size={11} strokeWidth={3} />}
                    </span>
                    {o.label}
                  </label>
                </li>
              );
            })}
          </ul>
          {multiple && (
            <div className="flex justify-between border-t border-line p-2">
              <Button size="sm" disabled={!chosen.length} onClick={() => onChange('')}>
                Clear
              </Button>
              <Button size="sm" variant="primary" onClick={close}>
                Done
              </Button>
            </div>
          )}
        </>
      )}
    </FilterPopover>
  );
}

const iso = (d: Date) => d.toLocaleDateString('en-CA');
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const short = (value: string) =>
  new Date(`${value}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

function presets(): Array<[string, string, string]> {
  const now = new Date();
  const at = (n: number) => iso(addDays(now, n));
  return [
    ['Today', at(0), at(0)],
    ['Tomorrow', at(1), at(1)],
    ['Next 7 days', at(0), at(6)],
    ['Last 7 days', at(-6), at(0)],
    [
      'This month',
      iso(new Date(now.getFullYear(), now.getMonth(), 1)),
      iso(new Date(now.getFullYear(), now.getMonth() + 1, 0)),
    ],
  ];
}

function Month({
  month,
  from,
  to,
  onPick,
}: {
  month: Date;
  from: string;
  to: string;
  onPick: (day: string) => void;
}) {
  const year = month.getFullYear();
  const m = month.getMonth();
  const lead = (new Date(year, m, 1).getDay() + 6) % 7;
  const count = new Date(year, m + 1, 0).getDate();
  const today = iso(new Date());
  const name = month.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  return (
    <div role="group" aria-label={name}>
      <p className="mb-1.5 text-center text-[13px] font-semibold">{name}</p>
      <div className="grid grid-cols-7 text-center text-[13px]">
        {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => (
          <span key={d} aria-hidden className="py-1 text-[11px] text-muted">
            {d}
          </span>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <span key={`lead-${i}`} />
        ))}
        {Array.from({ length: count }, (_, i) => {
          const day = iso(new Date(year, m, i + 1));
          const end = day === from || day === to;
          const inside = !!from && !!to && day > from && day < to;
          return (
            <button
              key={day}
              type="button"
              aria-label={`${i + 1} ${name}`}
              aria-pressed={end || inside}
              onClick={() => onPick(day)}
              className={cx(
                'h-8 rounded-md',
                end ? 'bg-ink font-semibold text-surface' : inside ? 'bg-sunken' : 'hover:bg-hover',
                day === today && !end && 'shadow-[inset_0_0_0_1px_var(--ink)]',
              )}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function RangePanel({
  from,
  to,
  onApply,
  onCancel,
}: {
  from: string;
  to: string;
  onApply: (from: string, to: string) => void;
  onCancel: () => void;
}) {
  const [range, setRange] = useState({ from, to });
  const [month, setMonth] = useState(() => {
    const start = from ? new Date(`${from}T00:00:00`) : new Date();
    return new Date(start.getFullYear(), start.getMonth(), 1);
  });
  const step = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
  // First click starts a range, the second ends it.
  const pick = (day: string) =>
    setRange((r) =>
      !r.from || r.to !== '' || day < r.from ? { from: day, to: '' } : { from: r.from, to: day },
    );
  return (
    <div className="sm:grid sm:grid-cols-[140px_minmax(0,1fr)]">
      <div className="flex flex-wrap gap-1 border-line p-2 sm:block sm:border-e">
        {presets().map(([name, a, b]) => (
          <button
            key={name}
            type="button"
            aria-pressed={range.from === a && range.to === b}
            onClick={() => onApply(a, b)}
            className="rounded-md px-2.5 py-1.5 text-start text-[13px] hover:bg-hover aria-pressed:bg-sunken aria-pressed:font-semibold sm:block sm:w-full"
          >
            {name}
          </button>
        ))}
      </div>
      <div className="p-3">
        <div className="flex justify-between">
          <Button size="sm" aria-label="Previous month" onClick={() => step(-1)}>
            <ChevronLeft size={14} aria-hidden />
          </Button>
          <Button size="sm" aria-label="Next month" onClick={() => step(1)}>
            <ChevronRight size={14} aria-hidden />
          </Button>
        </div>
        <div className="-mt-6 grid gap-4 sm:grid-cols-2">
          <Month month={month} from={range.from} to={range.to} onPick={pick} />
          <Month
            month={new Date(month.getFullYear(), month.getMonth() + 1, 1)}
            from={range.from}
            to={range.to}
            onPick={pick}
          />
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-line p-2 sm:col-span-2">
        <span className="ps-1 text-[13px] text-muted">
          {range.from
            ? `${short(range.from)} – ${short(range.to || range.from)}`
            : 'Choose a first and last day'}
        </span>
        <span className="flex gap-2">
          <Button size="sm" onClick={() => (from || to ? onApply('', '') : onCancel())}>
            {from || to ? 'Clear' : 'Cancel'}
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={!range.from}
            onClick={() => onApply(range.from, range.to || range.from)}
          >
            Apply
          </Button>
        </span>
      </div>
    </div>
  );
}

/** A first and last day, from quick choices or a two-month calendar. */
export function DateRangeFilter({
  label,
  from,
  to,
  onChange,
}: {
  label: string;
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
}) {
  const preset = presets().find(([, a, b]) => a === from && b === to)?.[0];
  const set = !!(from || to);
  return (
    <FilterPopover
      label={`Filter by ${label.toLowerCase()} date`}
      set={set}
      width={620}
      text={
        <>
          {label}
          {set && (
            <strong className="font-semibold">
              : {preset ?? `${short(from || to)} – ${short(to || from)}`}
            </strong>
          )}
        </>
      }
    >
      {(close) => (
        <RangePanel
          from={from}
          to={to}
          onCancel={close}
          onApply={(a, b) => {
            onChange(a, b);
            close();
          }}
        />
      )}
    </FilterPopover>
  );
}
