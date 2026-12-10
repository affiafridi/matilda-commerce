'use client';

import { useEffect, useRef, useState } from 'react';
import type { CartAdd } from '@/lib/cart';
import { money } from '@/lib/money';
import type { AddonGroup } from '@/lib/types';
import type { BuyWords } from '@/lib/words';

/** Colours of the balloon add-ons, which have no photos yet; the longest name that fits wins. */
const SWATCH: Record<string, string> = {
  gold: '#d4b26a',
  lavender: '#bfa8dc',
  blue: '#8fb2de',
  'rose-gold': '#e3b3a3',
  'purple-red': '#8e3352',
  silver: '#c9cdd1',
  pink: '#eab0c0',
  purple: '#7d5a9e',
};
const swatch = (key: string) =>
  SWATCH[
    Object.keys(SWATCH)
      .sort((a, b) => b.length - a.length)
      .find((c) => key.startsWith(c)) ?? ''
  ] ?? '#ddd';

/** "Make it extra special": chosen before the product goes into the cart. */
export function ExtrasDialog({
  groups,
  base,
  like,
  note,
  words,
  onAdd,
  onBack,
  onClose,
}: {
  groups: AddonGroup[];
  /** Price of the product itself, in minor units, for the quantity chosen. */
  base: number;
  like: { currency: string; display: string };
  note: string;
  words: BuyWords;
  onAdd: (addOns: CartAdd['addOns'], note: string) => void;
  onBack?: () => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [picked, setPicked] = useState<Record<string, number>>({});
  const [tab, setTab] = useState('');
  const [query, setQuery] = useState('');
  const [message, setMessage] = useState(note);
  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);

  const items = groups.flatMap((g) => g.items.map((item) => ({ ...item, group: g })));
  const sum = items.reduce((total, i) => total + i.price.amount * (picked[i.id] ?? 0), 0);
  const chosen = (group: AddonGroup) => group.items.filter((i) => picked[i.id]).length;
  const missing = groups.some((g) => chosen(g) < Math.max(g.minSelect, g.required ? 1 : 0));
  const cards = items.some((i) => picked[i.id] && i.group.key.includes('card'));
  const total = items.length;
  const needle = query.trim().toLowerCase();
  const found = needle
    ? items.filter(
        (i) =>
          i.label.toLowerCase().includes(needle) || i.group.label.toLowerCase().includes(needle),
      )
    : [];
  /** The sets made for this product come first, then everyday ones, then the ones to browse. */
  const featured = groups.filter((g) => g.matched && g.level !== 'BRAND');
  const everyday = groups.filter((g) => g.matched && g.level === 'BRAND');
  const more = groups.filter((g) => !g.matched);
  const sections: Array<{ kicker?: string; group: AddonGroup }> = [
    ...featured.map((group, i) => ({ group, ...(i === 0 ? { kicker: words.forThis } : {}) })),
    ...everyday.map((group) => ({ group })),
    ...more.map((group, i) => ({ group, ...(i === 0 ? { kicker: words.moreExtras } : {}) })),
  ];
  const visible = tab ? sections.filter((s) => s.group.key === tab) : sections;

  const step = (item: (typeof items)[number], by: 1 | -1) => {
    const now = picked[item.id] ?? 0;
    const full = item.group.maxSelect !== null && chosen(item.group) >= item.group.maxSelect;
    if (by > 0 && !now && full) return;
    const next = Math.max(0, Math.min(item.maxQuantity, now + by));
    setPicked({ ...picked, [item.id]: next });
  };

  const card = (item: (typeof items)[number]) => {
    const quantity = picked[item.id] ?? 0;
    const photo = item.image?.urls.medium ?? item.image?.urls.thumbnail;
    return (
      <li key={item.id}>
        <div className={`xitem${quantity ? ' on' : ''}`}>
          <div className="xart">
            {photo ? (
              // eslint-disable-next-line @next/next/no-img-element -- sized by the API
              <img src={photo} alt={item.image?.alt ?? ''} loading="lazy" />
            ) : item.group.key.includes('balloon') ? (
              <i className="ball" style={{ background: swatch(item.key ?? '') }} />
            ) : (
              <svg width="30" height="30" viewBox="0 0 24 24" aria-hidden>
                <path
                  d="M4 5h16v14H4zM4 5l8 7 8-7"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.2"
                />
              </svg>
            )}
            {quantity ? (
              <span className="xstep">
                <button
                  type="button"
                  aria-label={`${words.less} ${item.label}`}
                  onClick={() => step(item, -1)}
                >
                  −
                </button>
                <output aria-live="polite">{quantity}</output>
                <button
                  type="button"
                  aria-label={`${words.more} ${item.label}`}
                  disabled={quantity >= item.maxQuantity}
                  onClick={() => step(item, 1)}
                >
                  +
                </button>
              </span>
            ) : (
              <button
                type="button"
                className="xplus"
                aria-label={`${words.add} ${item.label}`}
                onClick={() => step(item, 1)}
              >
                +
              </button>
            )}
          </div>
          <span className="xname">{item.label}</span>
          <small>{money(item.price, item.price.amount)}</small>
        </div>
      </li>
    );
  };

  return (
    <dialog
      className="extras"
      ref={dialog}
      aria-labelledby="xhead"
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && onClose()}
    >
      <div className="xhead">
        {onBack ? (
          <button type="button" className="qback" onClick={onBack}>
            ‹ {words.changeSize}
          </button>
        ) : (
          <span />
        )}
        <h2 id="xhead">{words.special}</h2>
        <button type="button" className="qx" aria-label={words.close} onClick={onClose}>
          ✕
        </button>
        {total > 6 && (
          <label className="xsearch">
            <span className="vh">{words.searchExtras}</span>
            <input
              type="search"
              value={query}
              placeholder={words.searchExtras}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
        )}
        {groups.length > 1 && !needle && (
          <div className="xtabs" role="group" aria-label={words.special}>
            {[{ key: '', label: words.all }, ...groups].map((g) => (
              <button
                key={g.key}
                type="button"
                aria-pressed={tab === g.key}
                onClick={() => setTab(g.key)}
              >
                {g.label}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="xbody">
        {needle ? (
          found.length ? (
            <ul className="xgrid">{found.map(card)}</ul>
          ) : (
            <p className="xnone" role="status">
              {words.noExtras}
            </p>
          )
        ) : (
          visible.map(({ kicker, group }) => (
            <section key={group.key} className="xset" aria-label={group.label}>
              {kicker && !tab && <p className="xkick">{kicker}</p>}
              {(sections.length > 1 || kicker) && !tab && <h3>{group.label}</h3>}
              <ul className="xgrid">{group.items.map((i) => card({ ...i, group }))}</ul>
            </section>
          ))
        )}
      </div>
      <div className="xbottom">
        {cards && (
          <label className="xmsg">
            <span className="vh">{words.cardMessage}</span>
            <textarea
              maxLength={200}
              placeholder={words.cardMessage}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
          </label>
        )}
        <div className="xfoot">
          <button
            type="button"
            className="btn"
            disabled={missing}
            onClick={() =>
              onAdd(
                Object.entries(picked)
                  .filter(([, q]) => q > 0)
                  .map(([addOnId, quantity]) => ({ addOnId, quantity })),
                message.trim(),
              )
            }
          >
            {words.addToCart} · {money(like, base + sum)}
          </button>
        </div>
      </div>
    </dialog>
  );
}
