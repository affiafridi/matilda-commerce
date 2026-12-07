'use client';

import { Check, ChevronsUpDown } from 'lucide-react';
import { type ReactNode, useRef, useState } from 'react';
import { brandMark, useBrandDetails } from '@/lib/brands';
import { useScope } from '../scope-context';
import { cx } from '../ui/primitives';
import { useDismiss } from './use-dismiss';

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter((w) => w.toLowerCase() !== 'by')
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join('');

/** Brand → market → branch in one place. Each level narrows the next. */
export function StoreSwitcher() {
  const { scope, choices, ready, branches, selectBrand, selectMarket, selectBranch } = useScope();
  const details = useBrandDetails();
  const mark = (id: string, name: string) => (
    <span
      aria-hidden
      className="flex size-7 shrink-0 items-center justify-center rounded-sm text-xs font-semibold text-white"
      style={{ background: brandMark(id, choices.brands) }}
    >
      {initials(name)}
    </span>
  );
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useDismiss(open, root, trigger, () => setOpen(false));

  const brand = choices.brands.find((b) => b.id === scope.brandId);
  const market = choices.markets.find((m) => m.id === scope.marketId);
  const branch = choices.branches.find((b) => b.id === scope.branchId);
  const markets = scope.brandId ? choices.markets : [];
  const title = !ready ? 'Loading access…' : (brand?.name ?? 'All brands');
  const marketCode = market?.code ?? (markets.length === 1 ? markets[0]?.code : undefined);
  const detail = [marketCode?.toUpperCase(), branch?.name ?? 'All branches']
    .filter(Boolean)
    .join(' · ');

  return (
    <div ref={root} className="relative h-full min-w-0">
      <button
        ref={trigger}
        type="button"
        disabled={!ready}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Switch store: ${title}, ${detail}`}
        onClick={() => setOpen((v) => !v)}
        className="flex h-full w-full min-w-0 items-center gap-2.5 px-3 text-start hover:bg-chrome-2 md:border-e md:border-chrome-line"
      >
        {brand ? (
          mark(brand.id, brand.name)
        ) : (
          <span
            aria-hidden
            className="flex size-7 shrink-0 items-center justify-center rounded-sm bg-chrome-ink text-xs font-semibold text-chrome"
          >
            All
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium leading-tight">{title}</span>
          <span className="hidden truncate text-xs text-chrome-muted sm:block">{detail}</span>
        </span>
        <ChevronsUpDown size={14} aria-hidden className="shrink-0 text-chrome-muted" />
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Switch store"
          className="fixed start-2 top-12 z-30 max-h-[75dvh] w-80 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-lg border border-line bg-surface p-1.5 text-ink shadow-pop"
        >
          <Choices
            legend="Brand"
            value={scope.brandId}
            locked={choices.brandLocked}
            allLabel={choices.allowAllBrands ? 'All brands' : null}
            options={choices.brands.map((b) => {
              const status = details.find((d) => d.id === b.id)?.status;
              return {
                id: b.id,
                name: b.name,
                icon: mark(b.id, b.name),
                meta: status ? status.charAt(0) + status.slice(1).toLowerCase() : undefined,
              };
            })}
            onChange={(id) => void selectBrand(id)}
          />
          {markets.length > 1 && (
            <Choices
              legend="Market"
              value={scope.marketId}
              locked={choices.marketLocked}
              allLabel="All markets"
              options={markets.map((m) => ({ id: m.id, name: m.code.toUpperCase() }))}
              onChange={selectMarket}
            />
          )}
          <Choices
            legend="Branch"
            value={scope.branchId}
            locked={choices.branchLocked}
            allLabel="All branches"
            allMeta={String(choices.branches.length)}
            options={choices.branches.map((b) => ({
              id: b.id,
              name: b.name,
              meta: branches.find((x) => x.id === b.id)?.city ?? undefined,
            }))}
            onChange={selectBranch}
          />
        </div>
      )}
    </div>
  );
}

interface Option {
  id: string;
  name: string;
  icon?: ReactNode;
  meta?: string;
}

function Choices({
  legend,
  value,
  locked,
  allLabel,
  allMeta,
  options,
  onChange,
}: {
  legend: string;
  value: string | null;
  locked: boolean;
  allLabel: string | null;
  allMeta?: string;
  options: Option[];
  onChange: (id: string | null) => void;
}) {
  const all: Option[] = allLabel
    ? [{ id: '', name: allLabel, meta: allMeta }, ...options]
    : options;
  return (
    <fieldset
      disabled={locked}
      title={locked ? 'Your access is limited to this selection' : undefined}
      className="border-b border-line py-1 last:border-b-0"
    >
      <legend className="px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
        {legend}
      </legend>
      {all.map((option) => {
        const checked = (value ?? '') === option.id;
        return (
          <label
            key={option.id}
            className={cx(
              'relative flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus',
              checked ? 'bg-sunken' : 'hover:bg-hover',
              locked && 'text-ink-2',
            )}
          >
            {/* The real radio covers the row, invisibly. */}
            <input
              type="radio"
              name={`scope-${legend}`}
              aria-label={option.name}
              checked={checked}
              onChange={() => onChange(option.id || null)}
              className="absolute inset-0 m-0 cursor-pointer opacity-0 disabled:cursor-default"
            />
            {option.icon}
            <span className="min-w-0 flex-1 truncate">{option.name}</span>
            {option.meta && <span className="shrink-0 text-xs text-muted">{option.meta}</span>}
            <Check size={14} aria-hidden className={cx('shrink-0', !checked && 'invisible')} />
          </label>
        );
      })}
    </fieldset>
  );
}
