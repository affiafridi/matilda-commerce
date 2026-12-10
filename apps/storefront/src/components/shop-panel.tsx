'use client';

import { PAGE } from '@/lib/paging';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { type ReactNode, useEffect, useOptimistic, useRef, useState, useTransition } from 'react';
import { Chevron, CloseIcon } from './icons';

export interface Selected {
  sort: '' | 'newest' | 'price_asc' | 'price_desc';
  attr: Record<string, string[]>;
  min: number | null;
  max: number | null;
  who: string[];
  flower: string[];
  show: number;
}
export interface Choice {
  key: string;
  label: string;
  count?: number;
  hex?: string | null;
}
type Word =
  | 'filterSort'
  | 'filters'
  | 'sortBy'
  | 'mostLoved'
  | 'newest'
  | 'priceLow'
  | 'priceHigh'
  | 'category'
  | 'price'
  | 'lowest'
  | 'highest'
  | 'colour'
  | 'size'
  | 'flower'
  | 'clear'
  | 'clearAll'
  | 'clearSearch'
  | 'show'
  | 'close'
  | 'remove';
type Chip = { label: string; remove: () => void };

const toggle = (list: string[], key: string) =>
  list.includes(key) ? list.filter((k) => k !== key) : [...list, key];

function Group({
  title,
  open,
  children,
}: {
  title: ReactNode;
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <details className="fg" open={open}>
      <summary>
        {title}
        <Chevron size={12} />
      </summary>
      <div>{children}</div>
    </details>
  );
}

/**
 * The side column (a sheet on phones), the active choices and the grid. Every choice is written to
 * the address, so a filtered page can be shared and the back button works.
 */
export function ShopPanel({
  selected: applied,
  total,
  nav,
  who,
  flower,
  colours,
  sizes,
  range,
  words,
  head,
  foot,
  more,
  none,
  children,
}: {
  selected: Selected;
  total: number;
  nav: Array<{ slug: string; name: string; href: string; current: boolean; count: number }>;
  who: Choice[];
  flower: Choice[];
  colours: Choice[];
  sizes: Array<{ key: string; label: string; keys: string[] }>;
  range: { min: number; max: number; currency: string } | null;
  words: Record<Word, string>;
  head: ReactNode;
  foot: ReactNode;
  more: string | null;
  none: string | null;
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const [sheet, setSheet] = useState(false);
  const [loading, setLoading] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const closer = useRef<HTMLButtonElement>(null);
  // A control shows the new choice at once, while the list for it is still on the way.
  const [selected, choose] = useOptimistic(applied);

  const go = (change: Partial<Selected>) => {
    // A new choice starts from the first products again.
    const next = { ...selected, show: PAGE, ...change };
    const q = new URLSearchParams();
    const search = params.get('q');
    if (search) q.set('q', search);
    if (next.sort) q.set('sort', next.sort);
    for (const [key, values] of Object.entries(next.attr)) {
      if (values.length) q.append('attr', `${key}:${values.join(',')}`);
    }
    if (next.min !== null) q.set('min', String(next.min));
    if (next.max !== null) q.set('max', String(next.max));
    if (next.who.length) q.set('who', next.who.join(','));
    if (next.flower.length) q.set('flower', next.flower.join(','));
    if (next.show > PAGE) q.set('show', String(next.show));
    const query = q.toString();
    setLoading(change.show !== undefined);
    start(() => {
      choose(next);
      router.push(query ? `${pathname}?${query}` : pathname, { scroll: false });
    });
  };
  const clear = () => go({ attr: {}, min: null, max: null, who: [], flower: [] });
  // With nothing to clear, an empty search is cleared itself: back to the whole shop.
  const filtered =
    Object.values(selected.attr).some((v) => v.length) ||
    selected.min !== null ||
    selected.max !== null ||
    selected.who.length > 0 ||
    selected.flower.length > 0;
  const startOver = () => {
    if (filtered) return clear();
    start(() => router.push(pathname, { scroll: false }));
  };

  useEffect(() => {
    // The phone bar and the side column sit under the header, whatever its height.
    const header = document.querySelector<HTMLElement>('header.site');
    if (!header) return;
    const watch = new ResizeObserver(() =>
      document.documentElement.style.setProperty('--hh', `${header.offsetHeight}px`),
    );
    watch.observe(header);
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    if (!sheet) return;
    closer.current?.focus();
    const button = opener.current;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setSheet(false);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('keydown', key);
      button?.focus();
    };
  }, [sheet]);

  const money = (n: number) => `${range?.currency ?? ''} ${n.toLocaleString('en')}`;
  // The slider moves freely; the list changes when it is let go.
  const priceKey = `${selected.min}-${selected.max}`;
  const [drag, setDrag] = useState<{ lo: number; hi: number; for: string } | null>(null);
  const dragged = drag?.for === priceKey ? drag : null;
  const lo = dragged?.lo ?? selected.min ?? range?.min ?? 0;
  const hi = dragged?.hi ?? selected.max ?? range?.max ?? 0;
  const percent = (n: number) =>
    range ? Math.min(100, Math.max(0, ((n - range.min) / (range.max - range.min)) * 100)) : 0;
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(wait.current), []);
  // After a short pause, so holding an arrow key asks for one list, not one per step.
  const settle = () => {
    if (!range || !dragged) return;
    clearTimeout(wait.current);
    wait.current = setTimeout(apply, 500);
  };
  const apply = () => {
    if (!range || !dragged) return;
    go({
      min: dragged.lo > range.min ? dragged.lo : null,
      max: dragged.hi < range.max ? dragged.hi : null,
    });
  };

  const colourOn = selected.attr.colour ?? [];
  const stemsOn = selected.attr.stems ?? [];
  const sizeOn = (keys: string[]) => keys.every((k) => stemsOn.includes(k));
  const colour = (key: string) => go({ attr: { ...selected.attr, colour: toggle(colourOn, key) } });
  const size = (keys: string[]) =>
    go({
      attr: {
        ...selected.attr,
        stems: sizeOn(keys)
          ? stemsOn.filter((k) => !keys.includes(k))
          : [...new Set([...stemsOn, ...keys])],
      },
    });

  const chips: Chip[] = [];
  if (selected.min !== null || selected.max !== null) {
    chips.push({
      label: `${money(lo)} – ${money(hi)}`,
      remove: () => go({ min: null, max: null }),
    });
  }
  for (const c of colours.filter((c) => colourOn.includes(c.key))) {
    chips.push({ label: c.label, remove: () => colour(c.key) });
  }
  for (const s of sizes.filter((s) => sizeOn(s.keys))) {
    chips.push({ label: s.label, remove: () => size(s.keys) });
  }
  for (const c of flower.filter((c) => selected.flower.includes(c.key))) {
    chips.push({ label: c.label, remove: () => go({ flower: toggle(selected.flower, c.key) }) });
  }
  for (const c of who.filter((c) => selected.who.includes(c.key))) {
    chips.push({ label: c.label, remove: () => go({ who: toggle(selected.who, c.key) }) });
  }

  const sorts: Array<[Selected['sort'], string]> = [
    ['', words.mostLoved],
    ['newest', words.newest],
    ['price_asc', words.priceLow],
    ['price_desc', words.priceHigh],
  ];

  return (
    <>
      <div className="phbar" id="phbar">
        <button
          ref={opener}
          type="button"
          className="fbtn"
          aria-controls="filters"
          aria-expanded={sheet}
          onClick={() => setSheet(!sheet)}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden fill="none">
            <path
              d="M4 7h10M18 7h2M4 17h4M12 17h8"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
            <circle cx="16" cy="7" r="2" stroke="currentColor" strokeWidth="1.5" />
            <circle cx="10" cy="17" r="2" stroke="currentColor" strokeWidth="1.5" />
          </svg>
          <span>{words.filterSort}</span>
          {chips.length > 0 && <b>{chips.length}</b>}
        </button>
      </div>
      <div className="shop">
        <aside
          className={sheet ? 'filters open' : 'filters'}
          id="filters"
          aria-label={words.filterSort}
        >
          <div className="fhead">
            <h2>{words.filterSort}</h2>
            <button
              ref={closer}
              type="button"
              aria-label={words.close}
              onClick={() => setSheet(false)}
            >
              <CloseIcon />
            </button>
          </div>
          <div className="fscroll">
            <Group
              title={
                <span>
                  <span>{words.sortBy}</span>
                  <small>{sorts.find(([v]) => v === selected.sort)?.[1]}</small>
                </span>
              }
            >
              <div className="radios" role="radiogroup" aria-label={words.sortBy}>
                {sorts.map(([value, label]) => (
                  <label key={value}>
                    <input
                      type="radio"
                      name="sort"
                      checked={selected.sort === value}
                      onChange={() => go({ sort: value })}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </Group>
            <p className="ftitle">{words.filters}</p>
            <Group title={<span>{words.category}</span>} open>
              <nav aria-label={words.category}>
                <ul className="cats">
                  {nav.map((c) => (
                    <li key={c.slug}>
                      <Link href={c.href} aria-current={c.current ? 'page' : undefined}>
                        {c.name} <span className="n">({c.count})</span>
                      </Link>
                      {c.current && who.length > 0 && (
                        <ul>
                          {who.map((w) => (
                            <li key={w.key}>
                              <label className="check">
                                <input
                                  type="checkbox"
                                  checked={selected.who.includes(w.key)}
                                  onChange={() => go({ who: toggle(selected.who, w.key) })}
                                />
                                <span>
                                  {w.label} <span className="n">({w.count})</span>
                                </span>
                              </label>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  ))}
                </ul>
              </nav>
            </Group>
            {range && (
              <Group title={<span>{words.price}</span>} open>
                <div className="range">
                  <i>
                    <b
                      style={{
                        insetInlineStart: `${percent(lo)}%`,
                        insetInlineEnd: `${100 - percent(hi)}%`,
                      }}
                    />
                  </i>
                  {(['lo', 'hi'] as const).map((end) => (
                    <input
                      key={end}
                      type="range"
                      aria-label={end === 'lo' ? words.lowest : words.highest}
                      min={range.min}
                      max={range.max}
                      step={10}
                      value={end === 'lo' ? lo : hi}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setDrag({
                          lo: end === 'lo' ? Math.min(v, hi - 20) : lo,
                          hi: end === 'hi' ? Math.max(v, lo + 20) : hi,
                          for: priceKey,
                        });
                      }}
                      onPointerUp={settle}
                      onKeyUp={settle}
                    />
                  ))}
                </div>
                <div className="prices">
                  <span>{money(lo)}</span>
                  <span>{money(hi)}</span>
                </div>
              </Group>
            )}
            {colours.length > 0 && (
              <Group title={<span>{words.colour}</span>} open>
                <div className="swatches">
                  {colours.map((c) => (
                    <button
                      key={c.key}
                      type="button"
                      aria-pressed={colourOn.includes(c.key)}
                      aria-label={c.label}
                      title={c.label}
                      style={{ background: c.hex ?? undefined }}
                      onClick={() => colour(c.key)}
                    />
                  ))}
                </div>
              </Group>
            )}
            {sizes.length > 0 && (
              <Group title={<span>{words.size}</span>} open>
                <div className="opts">
                  {sizes.map((s) => (
                    <button
                      key={s.key}
                      type="button"
                      className="opt"
                      aria-pressed={sizeOn(s.keys)}
                      onClick={() => size(s.keys)}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </Group>
            )}
            {flower.length > 0 && (
              <Group title={<span>{words.flower}</span>} open={selected.flower.length > 0}>
                <div className="checks">
                  {flower.map((c) => (
                    <label key={c.key} className="check">
                      <input
                        type="checkbox"
                        checked={selected.flower.includes(c.key)}
                        onChange={() => go({ flower: toggle(selected.flower, c.key) })}
                      />
                      <span>{c.label}</span>
                      <span className="n">{c.count}</span>
                    </label>
                  ))}
                </div>
              </Group>
            )}
          </div>
          <div className="ffoot">
            <button type="button" className="btn line" onClick={clear}>
              {words.clear}
            </button>
            <button type="button" className="btn" onClick={() => setSheet(false)}>
              {words.show} {total}
            </button>
          </div>
        </aside>
        <section className="results" aria-labelledby="h1">
          {head}
          <div className="chips" role="group" aria-label={words.filters}>
            {chips.map((chip) => (
              <button
                key={chip.label}
                type="button"
                className="chip"
                aria-label={`${chip.label}, ${words.remove}`}
                onClick={chip.remove}
              >
                {chip.label}
                <CloseIcon />
              </button>
            ))}
            {chips.length > 1 && (
              <button type="button" className="clear u" onClick={clear}>
                {words.clearAll}
              </button>
            )}
          </div>
          <div className="pgrid" aria-live="polite" aria-busy={pending}>
            {pending && !loading ? (
              Array.from({ length: 8 }, (_, i) => (
                <div key={i}>
                  <div className="skel" />
                  <i />
                  <i />
                </div>
              ))
            ) : none ? (
              <div className="none">
                <p>{none}</p>
                <button type="button" className="btn line" onClick={startOver}>
                  {filtered || !params.get('q') ? words.clearAll : words.clearSearch}
                </button>
              </div>
            ) : (
              children
            )}
          </div>
          {foot}
          {more && (
            <div className="more" style={{ marginTop: 14 }}>
              <button
                type="button"
                className="btn line"
                disabled={pending}
                onClick={() => go({ show: selected.show + PAGE })}
              >
                {more}
              </button>
            </div>
          )}
        </section>
      </div>
      {sheet && <div className="scrim" aria-hidden onClick={() => setSheet(false)} />}
    </>
  );
}
