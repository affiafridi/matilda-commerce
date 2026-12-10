'use client';

import { Inbox, ChevronDown, Search, X } from 'lucide-react';
import Link from 'next/link';
import {
  Fragment,
  type ReactNode,
  type SelectHTMLAttributes,
  forwardRef,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { type Tone, toneOf } from '@/lib/status-tone';
import { Button, FIELD_CONTROL, cx } from './primitives';

export type { Tone };

/*
 * Shared admin building blocks, styled after the approved redesign
 * (docs/design/admin-mockups/admin.html). Screens keep their data logic and compose these.
 */

/* ------------------------------------------------------------------ page chrome */

export function PageHeader({
  title,
  crumbs,
  actions,
  status,
  lede,
}: {
  title: string;
  lede?: string;
  crumbs?: Array<{ label: string; href?: string }>;
  actions?: ReactNode;
  status?: ReactNode;
}) {
  return (
    <header className="mb-4">
      {crumbs && crumbs.length > 0 && (
        <nav aria-label="Breadcrumb" className="mb-1.5 text-[13px] text-muted">
          <ol className="flex flex-wrap items-center gap-1.5">
            {crumbs.map((c, i) => (
              <li key={c.label} className="flex items-center gap-1.5">
                {c.href ? (
                  <Link href={c.href} className="hover:text-ink">
                    {c.label}
                  </Link>
                ) : (
                  <span>{c.label}</span>
                )}
                {i < crumbs.length - 1 && <span aria-hidden>/</span>}
              </li>
            ))}
          </ol>
        </nav>
      )}
      <div className="flex min-h-[34px] flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="text-xl font-semibold tracking-tight text-ink">{title}</h1>
        {status}
        <div className="flex-1" />
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {lede && <p className="mt-1 max-w-prose text-[13px] text-muted">{lede}</p>}
    </header>
  );
}

/* ------------------------------------------------------------------ status */

const TONE_CLASS: Record<Tone, string> = {
  ok: 'bg-ok-bg text-ok',
  warn: 'bg-warn-bg text-warn',
  danger: 'bg-danger-bg text-danger',
  info: 'bg-info-bg text-info',
  off: 'bg-sunken text-ink-2',
  draft: 'bg-transparent text-ink-2 shadow-[inset_0_0_0_1px_var(--line-strong)]',
};

/** Status is always a word; the dot and colour only reinforce it. */
export function StatusTag({ value, label, tone }: { value: string; label?: string; tone?: Tone }) {
  const t = tone ?? toneOf(value);
  const text = label ?? value.charAt(0) + value.slice(1).toLowerCase().replaceAll('_', ' ');
  return (
    <span
      className={cx(
        'inline-flex h-[22px] items-center gap-1.5 whitespace-nowrap rounded-full px-2 text-xs font-medium',
        TONE_CLASS[t],
      )}
    >
      <span
        aria-hidden
        className={cx(
          'size-1.5 shrink-0 rounded-full',
          t === 'draft' ? 'border-[1.5px] border-current' : 'bg-current',
        )}
      />
      {text}
    </span>
  );
}

/* ------------------------------------------------------------------ list views and filters */

export interface ListView {
  id: string;
  label: string;
  count?: number;
}

/** Built-in views above a list (All, Needs action, Drafts...). Each is a filter preset. */
export function ViewTabs({
  label,
  views,
  value,
  onChange,
}: {
  label: string;
  views: ListView[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex gap-0.5 overflow-x-auto overflow-y-hidden border-b border-line px-2 pt-1.5"
    >
      {views.map((v) => (
        <button
          key={v.id}
          type="button"
          aria-pressed={v.id === value}
          onClick={() => onChange(v.id)}
          className={cx(
            '-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-2.5 pb-2 pt-2 font-medium',
            v.id === value ? 'border-ink text-ink' : 'border-transparent text-muted hover:text-ink',
          )}
        >
          {v.label}
          {v.count !== undefined && (
            <span className="tabular rounded-full bg-sunken px-1.5 text-xs text-ink-2">
              {v.count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

/** Row of search and filters inside a list panel. */
export function FilterBar({ children }: { children: ReactNode }) {
  return (
    <div className="list-filters flex flex-wrap items-center gap-2 border-b border-line px-3 py-2.5">
      {children}
    </div>
  );
}

/**
 * One filter. Without a value it is a dashed "+ Status" button; with a value it shows the choice
 * and a clear button.
 */
export function FilterChip({
  label,
  value,
  onClick,
  onClear,
}: {
  label: string;
  value?: string | null;
  onClick?: () => void;
  onClear?: () => void;
}) {
  if (!value) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="inline-flex h-[30px] items-center gap-1 rounded-md border border-dashed border-line-strong px-2.5 text-[13px] text-ink-2 hover:bg-hover"
      >
        <span aria-hidden>+</span> {label}
      </button>
    );
  }
  return (
    <span className="inline-flex h-[30px] items-center rounded-md border border-line-strong bg-sunken text-[13px]">
      <button type="button" onClick={onClick} className="h-full ps-2.5 pe-1 text-ink">
        {label}: <b className="font-medium">{value}</b>
      </button>
      {onClear && (
        <button
          type="button"
          onClick={onClear}
          aria-label={`Clear ${label.toLowerCase()} filter`}
          className="grid h-full w-7 place-items-center text-muted hover:text-ink"
        >
          <X size={13} aria-hidden />
        </button>
      )}
    </span>
  );
}

/* ------------------------------------------------------------------ table */

export interface Column<T> {
  id: string;
  header: string;
  cell: (row: T) => ReactNode;
  className?: string;
  /** Visually hide the header (e.g. an actions column) while keeping it for screen readers. */
  hideHeader?: boolean;
}

export interface RowSelection<T> {
  selected: ReadonlySet<string>;
  onChange: (next: Set<string>) => void;
  /** Accessible name of a row's checkbox, e.g. the order number. */
  label: (row: T) => string;
}

export function DataTable<T>({
  caption,
  columns,
  rows,
  rowKey,
  loading,
  error,
  onRetry,
  empty,
  toolbar,
  footer,
  selection,
  onRowClick,
  stack,
  expanded,
}: {
  /** Content shown in its own row under an opened row. */
  expanded?: (row: T) => ReactNode;
  caption: string;
  /** On a phone, show each row as a short block of labelled lines instead of scrolling sideways. */
  stack?: boolean;
  columns: Array<Column<T>>;
  rows: T[] | undefined;
  rowKey: (row: T) => string;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  empty: ReactNode;
  /** Views, search and filters shown inside the same panel, above the table. */
  toolbar?: ReactNode;
  /** Pager or totals shown inside the panel, below the table. */
  footer?: ReactNode;
  selection?: RowSelection<T>;
  /**
   * Opens the row when it is clicked anywhere. A shortcut for the mouse only: each row must still
   * contain a real link or button for keyboard and screen-reader users.
   */
  onRowClick?: (row: T) => void;
}) {
  const span = columns.length + (selection ? 1 : 0);
  const keys = rows?.map(rowKey) ?? [];
  const allSelected =
    !!selection && keys.length > 0 && keys.every((k) => selection.selected.has(k));
  const someSelected = !!selection && keys.some((k) => selection.selected.has(k));
  const headerBox = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (headerBox.current) headerBox.current.indeterminate = someSelected && !allSelected;
  }, [someSelected, allSelected]);

  const toggle = (key: string, on: boolean) => {
    if (!selection) return;
    const next = new Set(selection.selected);
    if (on) next.add(key);
    else next.delete(key);
    selection.onChange(next);
  };

  return (
    <div className="list-panel overflow-hidden rounded-lg border border-line bg-surface">
      {toolbar}
      {/* `relative` keeps visually hidden text inside the scrolling box, so it cannot widen the page. */}
      <div className="relative overflow-x-auto">
        <table
          className={cx(
            'tabular w-full border-collapse text-[13px]',
            // An empty or loading list needs no width of its own, so its message stays on screen.
            !!rows?.length && 'min-w-[40rem]',
            stack && 'stack-table',
          )}
        >
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-b border-line bg-raised text-xs text-muted">
              {selection && (
                <th scope="col" className="h-9 w-10 ps-3">
                  <input
                    ref={headerBox}
                    type="checkbox"
                    className="size-4 accent-[var(--ink)] align-middle"
                    aria-label={`Select all ${caption.toLowerCase()}`}
                    checked={allSelected}
                    onChange={(e) => {
                      const next = new Set(selection.selected);
                      for (const k of keys) {
                        if (e.target.checked) next.add(k);
                        else next.delete(k);
                      }
                      selection.onChange(next);
                    }}
                  />
                </th>
              )}
              {columns.map((c) => (
                <th
                  key={c.id}
                  scope="col"
                  className={cx(
                    'h-9 whitespace-nowrap px-3 font-medium',
                    // Two alignment classes would fight; a right-aligned column heads its figures.
                    c.className?.includes('text-end') ? '' : 'text-start',
                    c.className,
                  )}
                >
                  <span className={c.hideHeader ? 'sr-only' : undefined}>{c.header}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading &&
              [0, 1, 2].map((i) => (
                <tr key={i} className="border-b border-line last:border-b-0" aria-hidden>
                  {Array.from({ length: span }, (_, j) => (
                    <td key={j} className="h-12 px-3">
                      <span className="block h-2.5 w-3/4 animate-pulse rounded-sm bg-sunken" />
                    </td>
                  ))}
                </tr>
              ))}
            {loading && (
              <tr className="sr-only">
                <td>Loading {caption.toLowerCase()}</td>
              </tr>
            )}
            {!loading && error && (
              <tr>
                <td colSpan={span} className="px-4 py-8">
                  <p className="font-medium text-danger" role="alert">
                    {error}
                  </p>
                  {onRetry && (
                    <Button className="mt-3" onClick={onRetry}>
                      Try again
                    </Button>
                  )}
                </td>
              </tr>
            )}
            {!loading && !error && rows?.length === 0 && (
              <tr>
                <td colSpan={span} className="px-4 py-14 text-center">
                  <span
                    aria-hidden
                    className="mx-auto mb-3 grid size-11 place-items-center rounded-lg bg-sunken text-ink-2"
                  >
                    <Inbox size={18} />
                  </span>
                  <div className="mx-auto max-w-sm text-sm text-muted">{empty}</div>
                </td>
              </tr>
            )}
            {!loading &&
              !error &&
              rows?.map((row) => {
                const key = rowKey(row);
                const checked = selection?.selected.has(key) ?? false;
                const inner = expanded?.(row);
                return (
                  <Fragment key={key}>
                    <tr
                      aria-selected={selection ? checked : undefined}
                      onClick={
                        onRowClick
                          ? (e) => {
                              const target = e.target as HTMLElement;
                              if (target.closest('a,button,input,select,textarea,label')) return;
                              onRowClick(row);
                            }
                          : undefined
                      }
                      className={cx(
                        'border-b border-line last:border-b-0',
                        checked ? 'bg-[#f1f4fa]' : 'hover:bg-raised',
                        onRowClick && 'cursor-pointer',
                      )}
                    >
                      {selection && (
                        <td className="h-12 w-10 ps-3">
                          <input
                            type="checkbox"
                            className="size-4 accent-[var(--ink)] align-middle"
                            aria-label={`Select ${selection.label(row)}`}
                            checked={checked}
                            onChange={(e) => toggle(key, e.target.checked)}
                          />
                        </td>
                      )}
                      {columns.map((c) => (
                        <td
                          key={c.id}
                          data-label={c.hideHeader ? '' : c.header}
                          className={cx('h-12 px-3 align-middle', c.className)}
                        >
                          {stack ? <div className="min-w-0">{c.cell(row)}</div> : c.cell(row)}
                        </td>
                      ))}
                    </tr>
                    {inner ? (
                      <tr className="border-b border-line bg-raised last:border-b-0">
                        {selection && <td />}
                        <td colSpan={columns.length} className="p-3">
                          {inner}
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
          </tbody>
        </table>
      </div>
      {footer}
    </div>
  );
}

export function Pager({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}) {
  if (total === 0) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <div className="list-pager tabular flex items-center justify-between gap-3 py-3 text-[13px] text-muted">
      <span>
        {from} to {to} of {total}
      </span>
      <div className="flex gap-1.5">
        <Button size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <Button size="sm" disabled={to >= total} onClick={() => onPage(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  );
}

/** Actions for the selected rows of a list, floating at the bottom of the screen. */
export function BulkBar({
  count,
  noun,
  onClear,
  children,
}: {
  count: number;
  /** Plural noun for the announcement, e.g. "orders". */
  noun: string;
  onClear: () => void;
  children: ReactNode;
}) {
  if (count === 0) return null;
  return (
    <div
      role="region"
      aria-label={`Actions for ${count} selected ${noun}`}
      className="fixed bottom-5 left-1/2 z-30 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2 overflow-x-auto rounded-lg bg-chrome py-1.5 pe-1.5 ps-3.5 text-chrome-ink shadow-pop"
    >
      <span className="me-1.5 whitespace-nowrap text-[13px]" aria-live="polite">
        {count} selected
      </span>
      <div className="flex gap-1.5 [&_button]:border-chrome-line [&_button]:bg-chrome-2 [&_button]:text-chrome-ink [&_button]:shadow-none [&_button:hover]:bg-[#38383e]">
        {children}
        <Button size="sm" variant="quiet" onClick={onClear} aria-label="Clear selection">
          <X size={14} aria-hidden />
        </Button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ editing */

/**
 * Appears at the top of the page while a form has unsaved changes, so Save is always one click
 * away on long editors.
 */
export function SaveBar({
  dirty,
  busy,
  onDiscard,
  onSave,
  saveLabel = 'Save',
  message = 'Unsaved changes',
}: {
  dirty: boolean;
  busy?: boolean;
  onDiscard: () => void;
  onSave?: () => void;
  saveLabel?: string;
  message?: string;
}) {
  if (!dirty) return null;
  return (
    <div
      role="region"
      aria-label="Unsaved changes"
      className="sticky top-[var(--shell-top,0px)] z-20 -mx-4 mb-4 flex items-center gap-3 bg-chrome px-4 py-2.5 text-chrome-ink md:-mx-5 md:px-5"
    >
      <span className="text-[13px]">{message}</span>
      <div className="ms-auto flex gap-2">
        <Button
          variant="quiet"
          onClick={onDiscard}
          disabled={busy}
          className="text-chrome-ink hover:bg-chrome-2 hover:text-chrome-ink"
        >
          Discard
        </Button>
        <Button
          type={onSave ? 'button' : 'submit'}
          onClick={onSave}
          busy={busy}
          className="border-white bg-white text-ink hover:bg-sunken"
        >
          {saveLabel}
        </Button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ form controls */

interface SelectFieldProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'> {
  label: string;
  hideLabel?: boolean;
  error?: string | undefined;
  help?: string | undefined;
  compact?: boolean;
}

export const SelectField = forwardRef<HTMLSelectElement, SelectFieldProps>(function SelectField(
  { label, hideLabel, error, help, compact, className, children, ...rest },
  ref,
) {
  const id = useId();
  return (
    <div className={compact ? '' : 'mt-4 first:mt-0'}>
      <label
        htmlFor={id}
        className={cx('mb-1 block text-[13px] font-medium text-ink', hideLabel && 'sr-only')}
      >
        {label}
      </label>
      <div className="relative">
        <select
          ref={ref}
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-err` : help ? `${id}-help` : undefined}
          className={cx(
            FIELD_CONTROL,
            // The chevron below is the only arrow; the browser's own picker icon is hidden.
            'appearance-none pe-8 [&::picker-icon]:hidden',
            error ? 'border-danger' : 'border-line-strong',
            className,
          )}
          {...rest}
        >
          {children}
        </select>
        <ChevronDown
          size={14}
          aria-hidden
          className="pointer-events-none absolute end-2.5 top-1/2 -translate-y-1/2 text-muted"
        />
      </div>
      {help && !error && (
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

export function Checkbox({
  label,
  help,
  ...rest
}: { label: string; help?: string } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const id = useId();
  return (
    <div className="mt-4 flex items-start gap-2.5">
      <input
        id={id}
        type="checkbox"
        className="mt-0.5 size-4 shrink-0 accent-[var(--ink)]"
        {...rest}
      />
      <label htmlFor={id} className="text-[13px] text-ink">
        {label}
        {help && <span className="block text-xs text-muted">{help}</span>}
      </label>
    </div>
  );
}

/** Search box that waits for a pause in typing before it reports a value. */
export function SearchBox({
  label,
  placeholder,
  onSearch,
}: {
  label: string;
  placeholder: string;
  onSearch: (value: string) => void;
}) {
  const [value, setValue] = useState('');
  const callback = useRef(onSearch);
  useEffect(() => {
    callback.current = onSearch;
  });
  useEffect(() => {
    const t = setTimeout(() => callback.current(value.trim()), 300);
    return () => clearTimeout(t);
  }, [value]);
  const id = useId();
  return (
    <div className="relative w-72 max-w-full">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Search
        size={14}
        aria-hidden
        className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-muted"
      />
      <input
        id={id}
        type="search"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder}
        className={cx(FIELD_CONTROL, 'h-[30px] border-line-strong ps-8')}
      />
    </div>
  );
}

export function Toolbar({ children }: { children: ReactNode }) {
  return <div className="list-toolbar mb-3 flex flex-wrap items-center gap-2">{children}</div>;
}

/* ------------------------------------------------------------------ drawer */

/** Side panel on the native <dialog>: focus is trapped, Esc closes, focus returns to the trigger. */
export function Drawer({
  open,
  title,
  onClose,
  children,
  footer,
  wide,
}: {
  /** For editors with tables inside. */
  wide?: boolean;
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className={cx(
        'm-auto max-h-[calc(100dvh-2rem)] max-w-[calc(100vw-1rem)] overflow-hidden rounded-xl border border-line bg-surface p-0 text-ink shadow-pop',
        wide ? 'w-[52rem]' : 'w-[520px]',
      )}
    >
      {open && (
        <div className="flex max-h-[calc(100dvh-2rem)] flex-col">
          <div className="flex h-14 shrink-0 items-center justify-between border-b border-line px-5">
            <h2 id={titleId} className="text-base font-semibold">
              {title}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="flex size-8 items-center justify-center rounded-md text-muted hover:bg-sunken hover:text-ink"
            >
              <X size={18} aria-hidden />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 [--shell-top:0px]">
            {children}
          </div>
          {footer && (
            <div className="flex shrink-0 justify-end gap-2 border-t border-line bg-raised px-5 py-3">
              {footer}
            </div>
          )}
        </div>
      )}
    </dialog>
  );
}

/* ------------------------------------------------------------------ panels */

/** A titled panel. The main grouping block of detail and edit pages. */
export function Section({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="section-panel mb-4 rounded-lg border border-line bg-surface"
    >
      <div className="flex items-start justify-between gap-3 px-4 pb-1 pt-3.5">
        <div>
          <h2 id={id} className="text-sm font-semibold text-ink">
            {title}
          </h2>
          {description && <p className="mt-0.5 max-w-prose text-xs text-muted">{description}</p>}
        </div>
        {action}
      </div>
      <div className="px-4 pb-4 pt-2">{children}</div>
    </section>
  );
}

/** Main column and a narrower side column (detail and edit pages); stacked on small screens. */
export function SplitLayout({ main, side }: { main: ReactNode; side: ReactNode }) {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0">{main}</div>
      <div className="min-w-0">{side}</div>
    </div>
  );
}

/** Fields side by side on wide screens and stacked on narrow ones, all on one line. */
export function Fields({ children, columns = 2 }: { children: ReactNode; columns?: 2 | 3 }) {
  return (
    <div
      className={cx(
        'mt-4 grid items-start gap-x-3 gap-y-4 first:mt-0 [&>*]:!mt-0',
        columns === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2',
      )}
    >
      {children}
    </div>
  );
}

/** Label/value pairs for read-only detail blocks. */
export function Facts({ items }: { items: Array<[string, ReactNode]> }) {
  return (
    <dl className="grid grid-cols-[9rem_1fr] gap-x-3 gap-y-2.5 rounded-lg border border-line bg-surface p-4 text-[13px]">
      {items.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted">{k}</dt>
          <dd className="min-w-0 break-words">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** What a list or page shows before it has any data, with the next step to take. */
export function EmptyState({
  icon,
  title,
  children,
  actions,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="grid justify-items-center gap-2 px-6 py-12 text-center">
      {icon && (
        <span
          aria-hidden
          className="mb-1 grid size-11 place-items-center rounded-[10px] bg-sunken text-ink-2"
        >
          {icon}
        </span>
      )}
      <h2 className="text-base font-semibold text-ink">{title}</h2>
      {children && <div className="max-w-[44ch] text-[13px] text-muted">{children}</div>}
      {actions && <div className="mt-2 flex flex-wrap justify-center gap-2">{actions}</div>}
    </div>
  );
}
