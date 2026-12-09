'use client';

import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Arrow, BackArrow } from './icons';

/** A titled row that scrolls sideways, with its two buttons. */
export function Scroller({
  id,
  title,
  track,
  words,
  children,
}: {
  id: string;
  title: string;
  track: string;
  words: { back: string; more: string };
  children: ReactNode;
}) {
  const row = useRef<HTMLDivElement>(null);
  const [end, setEnd] = useState({ start: true, stop: false });
  const update = useCallback(() => {
    const el = row.current;
    if (!el) return;
    const x = Math.abs(el.scrollLeft);
    setEnd({ start: x < 2, stop: x >= el.scrollWidth - el.clientWidth - 2 });
  }, []);
  useEffect(() => {
    const frame = requestAnimationFrame(update);
    window.addEventListener('resize', update);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', update);
    };
  }, [update]);
  const step = (way: 1 | -1) => {
    const el = row.current;
    if (!el) return;
    const rtl = document.documentElement.dir === 'rtl' ? -1 : 1;
    el.scrollBy({ left: way * rtl * el.clientWidth * 0.8 });
  };
  return (
    <section aria-labelledby={id}>
      <div className="top">
        <div>
          <h2 id={id}>{title}</h2>
        </div>
        <div className="nav2">
          <button
            type="button"
            aria-label={words.back}
            disabled={end.start}
            onClick={() => step(-1)}
          >
            <BackArrow />
          </button>
          <button type="button" aria-label={words.more} disabled={end.stop} onClick={() => step(1)}>
            <Arrow />
          </button>
        </div>
      </div>
      <div className={`track ${track}`} ref={row} onScroll={update}>
        {children}
      </div>
    </section>
  );
}

/** Product groups under tabs; the cards of every group arrive with the page. */
export function Tabs({
  label,
  tabs,
}: {
  label: string;
  tabs: Array<{ label: string; panel: ReactNode }>;
}) {
  const [at, setAt] = useState(0);
  const [line, setLine] = useState({ left: 0, width: 0 });
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const move = () => {
      const el = list.current;
      const tab = el?.querySelectorAll<HTMLElement>('[role=tab]')[at];
      if (!el || !tab) return;
      const a = tab.getBoundingClientRect();
      const b = el.getBoundingClientRect();
      setLine({ left: a.left - b.left + el.scrollLeft, width: a.width });
    };
    const frame = requestAnimationFrame(move);
    window.addEventListener('resize', move);
    void document.fonts.ready.then(move);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', move);
    };
  }, [at]);
  return (
    <>
      <div
        className="tabs"
        role="tablist"
        aria-label={label}
        ref={list}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
          const rtl = document.documentElement.dir === 'rtl';
          const way = (e.key === 'ArrowRight') !== rtl ? 1 : -1;
          const n = (at + way + tabs.length) % tabs.length;
          setAt(n);
          list.current?.querySelectorAll<HTMLElement>('[role=tab]')[n]?.focus();
        }}
      >
        {tabs.map((tab, i) => (
          <button
            key={tab.label}
            type="button"
            role="tab"
            id={`tab-${i}`}
            aria-controls="tabpanel"
            aria-selected={i === at}
            tabIndex={i === at ? 0 : -1}
            onClick={() => setAt(i)}
          >
            {tab.label}
          </button>
        ))}
        <span className="ind" style={line} aria-hidden />
      </div>
      <div className="pgrid" id="tabpanel" role="tabpanel" aria-labelledby={`tab-${at}`} key={at}>
        {tabs[at]?.panel}
      </div>
    </>
  );
}
