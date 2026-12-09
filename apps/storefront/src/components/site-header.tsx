'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cartCount, onCart, openCart } from '@/lib/cart';
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { inLanguage } from '@/lib/navigation';
import {
  AccountIcon,
  Arrow,
  BagIcon,
  Chevron,
  CloseIcon,
  MenuIcon,
  PinIcon,
  SearchIcon,
} from './icons';

export interface NavLink {
  label: string;
  href: string | null;
  swatch?: string | null;
}
export interface NavEntry extends NavLink {
  columns: Array<{ title: string; links: NavLink[] }>;
  panel: ReactNode;
  all: { label: string; href: string } | null;
}
type Word =
  | 'menu'
  | 'close'
  | 'shop'
  | 'search'
  | 'account'
  | 'cart'
  | 'deliverTo'
  | 'where'
  | 'sameDay'
  | 'track';
interface Props {
  entries: NavEntry[];
  mobile: NavEntry[];
  cities: Array<{ code: string; name: string }>;
  base: string;
  /** False when the market has switched order tracking off. */
  tracking: boolean;
  logo: string;
  brand: string;
  language: { code: string; name: string } | null;
  sameDayHref: string | null;
  cutoff: ReactNode;
  deliveryNote: string;
  hint: { start: string; words: string[] } | null;
  words: Record<Word, string>;
}

const Item = ({ link }: { link: NavLink }) =>
  link.href ? (
    <Link href={link.href}>
      {link.swatch && <i className="sw" style={{ background: link.swatch }} aria-hidden />}
      {link.label}
    </Link>
  ) : (
    <span>{link.label}</span>
  );

/** The search box types suggestions, deletes them and types the next one. */
function useTypedHint(hint: Props['hint']) {
  const [typed, setTyped] = useState('');
  const key = hint ? `${hint.start}|${hint.words.join('|')}` : '';
  useEffect(() => {
    if (!key) return;
    const [start = '', ...words] = key.split('|');
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let word = 0;
    let length = 0;
    let step = 1;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const text = words[word % words.length] ?? '';
      let wait = step > 0 ? 85 : 40;
      length = still ? text.length : Math.max(0, Math.min(text.length, length + step));
      setTyped(start + text.slice(0, length) + (still ? '' : '|'));
      if (still) {
        word += 1;
        wait = 4000;
      } else if (step > 0 && length === text.length) {
        step = -1;
        wait = 1400;
      } else if (step < 0 && length === 0) {
        step = 1;
        word += 1;
        wait = 300;
      }
      timer = setTimeout(tick, wait);
    };
    timer = setTimeout(tick, 0);
    return () => clearTimeout(timer);
  }, [key]);
  return typed;
}

/** The header: logo, search, delivery city, language, account, cart and the menus. */
export function SiteHeader(props: Props) {
  const count = useSyncExternalStore(onCart, cartCount, () => 0);
  const { entries, mobile, cities, words, base } = props;
  const pathname = usePathname();
  // Remembered with the page they were opened on, so moving to another page closes them.
  const [menu, setMenu] = useState<{ index: number; on: string } | null>(null);
  const [drawerOn, setDrawerOn] = useState<string | null>(null);
  const [whereOn, setWhereOn] = useState<string | null>(null);
  const [city, setCity] = useState(cities[0]?.code ?? '');
  const [compact, setCompact] = useState(false);
  const active = menu?.on === pathname ? menu.index : null;
  const where = whereOn === pathname;
  const header = useRef<HTMLElement>(null);
  const drawer = useRef<HTMLDialogElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const typed = useTypedHint(props.hint);
  const cityName = cities.find((c) => c.code === city)?.name ?? '';

  useEffect(() => {
    const saved = localStorage.getItem('mf-city');
    if (saved && cities.some((c) => c.code === saved)) queueMicrotask(() => setCity(saved));
  }, [cities]);

  useEffect(() => {
    // Compact on the way down, full again on the way up.
    let last = 0;
    const scroll = () => {
      const y = Math.max(0, window.scrollY);
      if (y <= 180) setCompact(false);
      else if (Math.abs(y - last) > 12) setCompact(y > last);
      else return;
      last = y;
    };
    window.addEventListener('scroll', scroll, { passive: true });
    return () => window.removeEventListener('scroll', scroll);
  }, []);

  useEffect(() => {
    const dialog = drawer.current;
    if (!dialog) return;
    if (drawerOn === pathname && !dialog.open) dialog.showModal();
    if (drawerOn !== pathname && dialog.open) dialog.close();
  }, [drawerOn, pathname]);

  useEffect(() => {
    if (active === null && !where) return;
    const close = () => {
      setMenu(null);
      setWhereOn(null);
    };
    const away = (e: Event) => {
      if (!header.current?.contains(e.target as Node)) close();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      header.current?.querySelector<HTMLElement>('[aria-expanded=true]')?.focus();
      close();
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('focusin', away);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('focusin', away);
      document.removeEventListener('keydown', key);
    };
  }, [active, where]);

  const openLater = (index: number | null, delay: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(
      () => setMenu(index === null ? null : { index, on: pathname }),
      delay,
    );
  };
  const toggleWhere = () => {
    setMenu(null);
    setWhereOn(where ? null : pathname);
  };
  const logo = (
    // eslint-disable-next-line @next/next/no-img-element -- a small fixed brand file
    <img src={props.logo} alt={props.brand} />
  );
  // A full load, so the page direction and fonts change with the language.
  const switcher = (className?: string) =>
    props.language && (
      <a
        className={className}
        href={inLanguage(pathname, props.language.code)}
        lang={props.language.code}
        hrefLang={props.language.code}
      >
        {props.language.name}
      </a>
    );
  const sameDayLink = (className: string) =>
    props.sameDayHref && (
      <Link className={className} href={props.sameDayHref}>
        <i className="dot" aria-hidden />
        {words.sameDay}
      </Link>
    );

  return (
    <>
      <header
        ref={header}
        className={compact ? 'site compact' : 'site'}
        onMouseEnter={() => clearTimeout(timer.current)}
        onMouseLeave={() => openLater(null, 200)}
      >
        <div className="row1">
          <button
            type="button"
            className="ico menubtn"
            aria-label={words.menu}
            aria-haspopup="dialog"
            onClick={() => setDrawerOn(pathname)}
          >
            <MenuIcon />
          </button>
          <Link className="logo" href={base || '/'}>
            {logo}
          </Link>
          <form className="search" role="search" action={`${base}/search`}>
            <label className="vh" htmlFor="q">
              {words.search}
            </label>
            <input id="q" name="q" type="search" autoComplete="off" placeholder={typed} />
            <SearchIcon size={18} />
          </form>
          <div className="right">
            {cities.length > 0 && (
              <button
                type="button"
                className="where"
                aria-expanded={where}
                aria-controls="wherebox"
                onClick={toggleWhere}
              >
                <PinIcon />
                <span>
                  <small>{words.deliverTo}</small>
                  <b>
                    {cityName}
                    <Chevron />
                  </b>
                </span>
              </button>
            )}
            {switcher('langbtn')}
            <Link className="ico searchico" href={`${base}/search`} aria-label={words.search}>
              <SearchIcon />
            </Link>
            <Link className="ico hide-s" href={`${base}/account`} aria-label={words.account}>
              <AccountIcon />
            </Link>
            <Link
              className="ico"
              href={`${base}/cart`}
              aria-label={count ? `${words.cart} (${count})` : words.cart}
              data-cart
              onClick={(e) => {
                if (pathname.endsWith('/cart')) return;
                e.preventDefault();
                openCart();
              }}
            >
              <BagIcon />
              {count > 0 && (
                <span key={count} className="badge bump" aria-hidden>
                  {count}
                </span>
              )}
            </Link>
          </div>
        </div>
        <div className="phonerow">
          {cities.length > 0 ? (
            <button type="button" aria-expanded={where} onClick={toggleWhere}>
              <PinIcon size={16} />
              <span>{words.deliverTo}</span> <b>{cityName}</b>
              <Chevron />
            </button>
          ) : (
            <span />
          )}
          {switcher()}
        </div>
        <div className="row2">
          <nav className="cats-nav" aria-label={words.shop}>
            {sameDayLink('mm sd')}
            {entries.map((e, i) =>
              e.columns.length ? (
                <button
                  key={e.label}
                  type="button"
                  className="mm"
                  aria-expanded={active === i}
                  aria-controls={`panel-${i}`}
                  onMouseEnter={() => openLater(i, 120)}
                  onClick={() => {
                    clearTimeout(timer.current);
                    setWhereOn(null);
                    setMenu(active === i ? null : { index: i, on: pathname });
                  }}
                >
                  <span>{e.label}</span>
                  <Chevron />
                </button>
              ) : e.href ? (
                <Link
                  key={e.label}
                  className="mm"
                  href={e.href}
                  onMouseEnter={() => openLater(null, 120)}
                >
                  {e.label}
                </Link>
              ) : null,
            )}
          </nav>
          {props.cutoff}
        </div>
        {entries.map((e, i) =>
          e.columns.length ? (
            <div key={e.label} id={`panel-${i}`} className="mega" hidden={active !== i}>
              {e.columns.map((c, n) => (
                <div key={c.title}>
                  <h3>{c.title}</h3>
                  <ul>
                    {c.links.map((l) => (
                      <li key={l.label}>
                        <Item link={l} />
                      </li>
                    ))}
                  </ul>
                  {n === e.columns.length - 1 && e.all && (
                    <Link className="all" href={e.all.href}>
                      {e.all.label} <Arrow />
                    </Link>
                  )}
                </div>
              ))}
              {active === i && e.panel}
            </div>
          ) : null,
        )}
        <div className="pop" id="wherebox" role="dialog" aria-labelledby="whereh" hidden={!where}>
          <h2 id="whereh">{words.where}</h2>
          <div className="areas">
            {cities.map((c) => (
              <button
                key={c.code}
                type="button"
                aria-pressed={c.code === city}
                onClick={() => {
                  setCity(c.code);
                  localStorage.setItem('mf-city', c.code);
                  setWhereOn(null);
                }}
              >
                <span>{c.name}</span>
              </button>
            ))}
          </div>
          <p className="branchnote">{props.deliveryNote}</p>
        </div>
      </header>
      {active !== null && <div className="scrim" aria-hidden onClick={() => setMenu(null)} />}
      <dialog
        ref={drawer}
        className="mnav"
        aria-label={words.menu}
        onClose={() => setDrawerOn(null)}
        onClick={(e) => e.target === e.currentTarget && setDrawerOn(null)}
      >
        <div className="dhead" style={{ padding: '10px 0' }}>
          <span className="logo">{logo}</span>
          <button type="button" aria-label={words.close} onClick={() => setDrawerOn(null)}>
            <CloseIcon />
          </button>
        </div>
        {sameDayLink('plain')}
        {mobile.map((e) =>
          e.columns.length ? (
            <details key={e.label}>
              <summary>{e.label}</summary>
              <ul>
                {e.columns
                  .flatMap((c) => c.links)
                  .map((l) => (
                    <li key={l.label}>
                      <Item link={l} />
                    </li>
                  ))}
              </ul>
            </details>
          ) : e.href ? (
            <Link key={e.label} className="plain" href={e.href}>
              {e.label}
            </Link>
          ) : null,
        )}
        <Link className="plain" href={`${base}/account`}>
          {words.account}
        </Link>
        {props.tracking && (
          <Link className="plain" href={`${base}/track`}>
            {words.track}
          </Link>
        )}
      </dialog>
    </>
  );
}
