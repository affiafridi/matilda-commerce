'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cartCount, onCart, openCart } from '@/lib/cart';
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { csrfToken } from '@/lib/csrf';
import { inLanguage } from '@/lib/navigation';
import { openSearch } from './search-panel';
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
export interface AccountMenu {
  name: string;
  email: string;
  market: string;
  orders: string;
  details: string;
  addresses: string;
  signOut: string;
}
interface Props {
  /** Set when a customer is signed in: the avatar then opens a menu. */
  account: AccountMenu | null;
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
  /** The search panel the search box opens. */
  panel: ReactNode;
  hint: { start: string; words: string[]; icons: string[] } | null;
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

/**
 * The search box types a suggestion, holds it, deletes it and types the next one. It writes straight
 * into the element (no re-render of the header per letter) so it stays smooth.
 */
function useTypedHint(hint: Props['hint']) {
  const box = useRef<HTMLSpanElement>(null);
  const key = hint ? `${hint.start}|${hint.words.join('|')}` : '';
  const icons = hint?.icons.join('|') ?? '';
  useEffect(() => {
    const el = box.current;
    if (!key || !el) return;
    const [start = '', ...words] = key.split('|');
    const startEl = el.querySelector('.s');
    const wordEl = el.querySelector('.w');
    const iconEl = el.querySelector('.i');
    const marks = icons.split('|');
    if (!startEl || !wordEl || !iconEl || !words.length) return;
    startEl.textContent = start;
    let timer: ReturnType<typeof setTimeout>;
    let i = 0;
    const show = (text: string) => {
      wordEl.textContent = text;
      iconEl.textContent = text ? (marks[i % words.length] ?? '') : '';
    };
    const type = (n: number) => {
      const text = words[i % words.length] ?? '';
      show(text.slice(0, n));
      timer = setTimeout(
        n < text.length ? () => type(n + 1) : () => erase(text.length),
        n < text.length ? 55 : 1400,
      );
    };
    const erase = (n: number) => {
      const text = words[i % words.length] ?? '';
      show(text.slice(0, n));
      if (n > 0) timer = setTimeout(() => erase(n - 1), 24);
      else {
        i += 1;
        timer = setTimeout(() => type(0), 300);
      }
    };
    type(0);
    return () => clearTimeout(timer);
  }, [key, icons]);
  return box;
}

/** The avatar of a signed-in customer and the menu it opens. */
function AccountDropdown({
  account,
  base,
  label,
  open,
  setOpen,
}: {
  account: AccountMenu;
  base: string;
  label: string;
  open: boolean;
  setOpen: (open: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      box.current?.querySelector<HTMLElement>('button')?.focus();
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('focusin', away);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('focusin', away);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  async function signOut() {
    setBusy(true);
    await fetch(`/api/v1/customer/auth/logout?market=${account.market}`, {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrfToken() },
    }).catch(() => undefined);
    window.location.assign(`${base}/account`);
  }

  return (
    <div className="acctmenu hide-s" ref={box}>
      <button
        type="button"
        className="ico"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <AccountIcon />
      </button>
      {open && (
        <div className="acctpop" role="menu">
          <p className="who">
            <b>{account.name}</b>
            <span>{account.email}</span>
          </p>
          <Link role="menuitem" href={`${base}/account`}>
            {account.orders}
          </Link>
          <Link role="menuitem" href={`${base}/account/details`}>
            {account.details}
          </Link>
          <Link role="menuitem" href={`${base}/account/addresses`}>
            {account.addresses}
          </Link>
          <button
            type="button"
            role="menuitem"
            className="out"
            disabled={busy}
            onClick={() => void signOut()}
          >
            {account.signOut}
          </button>
        </div>
      )}
    </div>
  );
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
  const [acctOn, setAcctOn] = useState<string | null>(null);
  const acctOpen = acctOn === pathname;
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
  // The city list sits apart from its button in the page, so focus goes to it when it opens.
  useEffect(() => {
    if (where) header.current?.querySelector<HTMLElement>('#wherebox button')?.focus();
  }, [where]);

  /** Keeps Tab in reading order: from a menu's button into its links, and on to the next. */
  const menuTab = (e: React.KeyboardEvent, i: number) => {
    if (e.key !== 'Tab' || active !== i) return;
    const button = header.current?.querySelector<HTMLElement>(`[aria-controls="panel-${i}"]`);
    const links = [...(header.current?.querySelectorAll<HTMLElement>(`#panel-${i} a`) ?? [])];
    const at = links.indexOf(e.target as HTMLElement);
    let to: Element | null | undefined;
    if (e.target === button) to = e.shiftKey ? null : links[0];
    else if (e.shiftKey && at === 0) to = button;
    else if (!e.shiftKey && at === links.length - 1) to = button?.nextElementSibling;
    if (!(to instanceof HTMLElement)) return;
    e.preventDefault();
    if (at === links.length - 1 && !e.shiftKey) setMenu(null);
    to.focus();
  };

  const toggleWhere = () => {
    setMenu(null);
    setAcctOn(null);
    setWhereOn(where ? null : pathname);
  };
  const logo = (
    // eslint-disable-next-line @next/next/no-img-element -- a small fixed brand file
    <img src={props.logo} alt={props.brand} />
  );
  // A soft switch: the page's direction and language follow (HtmlLanguage) without a reload.
  const switcher = (className?: string) =>
    props.language && (
      <Link
        className={className}
        href={inLanguage(pathname, props.language.code)}
        lang={props.language.code}
        hrefLang={props.language.code}
        prefetch={false}
      >
        {props.language.name}
      </Link>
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
            <input
              id="q"
              name="q"
              type="search"
              autoComplete="off"
              placeholder=" "
              // Tabbing into the box must not open anything: a click, typing or an arrow does.
              onClick={() => props.panel && openSearch()}
              onKeyDown={(e) => {
                const empty = !e.currentTarget.value;
                if (!props.panel || !(e.key === 'ArrowDown' || (e.key === 'Enter' && empty)))
                  return;
                e.preventDefault();
                openSearch();
              }}
              onChange={(e) => {
                if (!props.panel) return;
                openSearch(e.target.value);
                e.target.value = '';
              }}
            />
            {props.hint && (
              <span className="typed" aria-hidden ref={typed}>
                <span className="s" />
                <span className="w" />
                <span className="i" />
              </span>
            )}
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
                  <b>
                    {cityName}
                    <Chevron />
                  </b>
                </span>
              </button>
            )}
            {switcher('langbtn')}
            <Link
              className="ico searchico"
              href={`${base}/search`}
              aria-label={words.search}
              onClick={(e) => {
                if (!props.panel) return;
                e.preventDefault();
                openSearch();
              }}
            >
              <SearchIcon />
            </Link>
            {props.account ? (
              <AccountDropdown
                account={props.account}
                base={base}
                label={words.account}
                open={acctOpen}
                setOpen={(on) => {
                  setMenu(null);
                  setWhereOn(null);
                  setAcctOn(on ? pathname : null);
                }}
              />
            ) : (
              <Link className="ico hide-s" href={`${base}/account`} aria-label={words.account}>
                <AccountIcon />
              </Link>
            )}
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
                  onKeyDown={(event) => menuTab(event, i)}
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
            <div
              key={e.label}
              id={`panel-${i}`}
              className="mega"
              hidden={active !== i}
              onKeyDown={(event) => menuTab(event, i)}
            >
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
      </header>
      {props.panel}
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
