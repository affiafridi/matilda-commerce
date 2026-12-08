'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Arrow, Chevron, CloseIcon, MenuIcon } from './icons';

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

const Item = ({ link }: { link: NavLink }) =>
  link.href ? (
    <Link href={link.href}>
      {link.swatch && <i className="sw" style={{ background: link.swatch }} aria-hidden />}
      {link.label}
    </Link>
  ) : (
    <span>{link.label}</span>
  );

/** The header row: menu with its panels, logo, tools, and the drawer used on small screens. */
export function Navigation({
  entries,
  mobile,
  logo,
  tools,
  extra,
  text,
}: {
  entries: NavEntry[];
  mobile: NavEntry[];
  logo: ReactNode;
  tools: ReactNode;
  /** Plain links that only the phone menu lists. */
  extra: NavLink[];
  text: { menu: string; close: string; shop: string };
}) {
  const pathname = usePathname();
  // Both are remembered with the page they were opened on, so moving to another page closes them.
  const [open, setOpen] = useState<{ index: number; on: string } | null>(null);
  const [drawerOn, setDrawerOn] = useState<string | null>(null);
  const active = open?.on === pathname ? open.index : null;
  const drawer = useRef<HTMLDialogElement>(null);
  const nav = useRef<HTMLElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const openLater = (index: number | null, delay: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(
      () => setOpen(index === null ? null : { index, on: pathname }),
      delay,
    );
  };

  useEffect(() => {
    const dialog = drawer.current;
    if (!dialog) return;
    if (drawerOn === pathname && !dialog.open) dialog.showModal();
    if (drawerOn !== pathname && dialog.open) dialog.close();
  }, [drawerOn, pathname]);

  useEffect(() => {
    // Hovering opens a panel after a moment; leaving the whole header closes it.
    const header = nav.current?.closest('header');
    if (!header) return;
    const leave = () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setOpen(null), 200);
    };
    const enter = () => clearTimeout(timer.current);
    header.addEventListener('mouseleave', leave);
    header.addEventListener('mouseenter', enter);
    return () => {
      header.removeEventListener('mouseleave', leave);
      header.removeEventListener('mouseenter', enter);
      clearTimeout(timer.current);
    };
  }, []);

  useEffect(() => {
    if (active === null) return;
    const header = nav.current?.closest('header');
    const away = (e: Event) => {
      if (!header?.contains(e.target as Node)) setOpen(null);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(null);
      document.getElementById(`menu-${active}`)?.focus();
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('focusin', away);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('focusin', away);
      document.removeEventListener('keydown', key);
    };
  }, [active]);

  return (
    <>
      <button
        type="button"
        className="menu ico"
        aria-label={text.menu}
        aria-haspopup="dialog"
        onClick={() => setDrawerOn(pathname)}
      >
        <MenuIcon />
      </button>
      <nav className="main" aria-label={text.shop} ref={nav}>
        {entries.map((e, i) =>
          e.columns.length ? (
            <button
              key={e.label}
              id={`menu-${i}`}
              type="button"
              className="mm-btn"
              aria-expanded={active === i}
              aria-controls={`panel-${i}`}
              onMouseEnter={() => openLater(i, 120)}
              onClick={() => {
                clearTimeout(timer.current);
                setOpen(active === i ? null : { index: i, on: pathname });
              }}
            >
              {e.label}
              <Chevron />
            </button>
          ) : e.href ? (
            <Link
              key={e.label}
              className="mm-btn"
              href={e.href}
              onMouseEnter={() => openLater(null, 120)}
            >
              {e.label}
            </Link>
          ) : null,
        )}
      </nav>
      {logo}
      {tools}
      {entries.map((e, i) =>
        e.columns.length ? (
          <div key={e.label} id={`panel-${i}`} className="mega" hidden={active !== i}>
            {e.columns.map((c, n) => (
              <div key={c.title}>
                <h2>{c.title}</h2>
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
      {active !== null &&
        createPortal(
          <div className="mscrim" aria-hidden onClick={() => setOpen(null)} />,
          document.body,
        )}
      <dialog
        ref={drawer}
        className="mnav"
        aria-label={text.menu}
        onClose={() => setDrawerOn(null)}
        onClick={(e) => e.target === e.currentTarget && setDrawerOn(null)}
      >
        <div className="inner">
          <div className="dhead">
            {logo}
            <button
              type="button"
              className="ico"
              aria-label={text.close}
              onClick={() => setDrawerOn(null)}
            >
              <CloseIcon />
            </button>
          </div>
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
                  {e.all && (
                    <li>
                      <Item link={e.all} />
                    </li>
                  )}
                </ul>
              </details>
            ) : e.href ? (
              <Link key={e.label} className="plain" href={e.href}>
                {e.label}
              </Link>
            ) : null,
          )}
          {extra.map((l) =>
            l.href ? (
              <Link key={l.label} className="plain" href={l.href}>
                {l.label}
              </Link>
            ) : null,
          )}
        </div>
      </dialog>
    </>
  );
}
