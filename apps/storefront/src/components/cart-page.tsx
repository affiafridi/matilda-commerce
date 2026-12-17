'use client';

import Link from 'next/link';
import { type FormEvent, type ReactNode, useEffect, useState, useSyncExternalStore } from 'react';
import { callCart, onCart, theCart, toast } from '@/lib/cart';
import type { CartLine } from '@/lib/cart-view';
import { money } from '@/lib/money';
import type { CartWords } from '@/lib/words';
import { lineDetail } from './cart-line-text';
import { LineExtras } from './line-extras';
import { Arrow, BagIcon } from './icons';

type Method = Parameters<typeof callCart>[1];

export function CartPage({
  shop,
  base,
  home,
  vat,
  words,
  startsEmpty,
  payments,
  children,
}: {
  shop: { market: string; language: string };
  base: string;
  home: string;
  vat: string;
  words: CartWords;
  /** Known on the server, so an empty cart is not first drawn as a full one. */
  startsEmpty: boolean;
  payments: ReactNode;
  /** The row of small gifts under the cart. */
  children: ReactNode;
}) {
  const cart = useSyncExternalStore(onCart, theCart, () => null);
  const [ready, setReady] = useState(startsEmpty);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [codeMessage, setCodeMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const { market, language } = shop;
  useEffect(() => {
    void callCart({ market, language }, 'GET').then(() => setReady(true));
  }, [market, language]);

  const send = async (method: Method, path: string, body?: object) => {
    setBusy(true);
    const result = await callCart(shop, method, path, body);
    setBusy(false);
    return result;
  };
  const change = async (method: Method, path: string, body?: object) => {
    if (!(await send(method, path, body)).ok) toast(words.failedChange);
  };
  const remove = async (line: CartLine) => {
    if (!(await send('DELETE', `/lines/${line.id}`)).ok) {
      toast(words.failedChange);
      return;
    }
    toast(`${words.removed}: ${line.name || words.gone}`, {
      label: words.undo,
      run: () => void change('POST', '/lines', line.again),
    });
  };
  const apply = async (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim()) return;
    const result = await send('PUT', '/coupon', { code: code.trim() });
    setCodeMessage({
      ok: result.ok,
      // The API says why in English; other languages get the plain sentence.
      text: result.ok ? words.codeOk : (language === 'en' && result.message) || words.codeBad,
    });
  };

  const totals = cart?.totals;
  const like = { currency: totals?.currency ?? '', display: '0.00' };
  const lines = cart?.lines ?? [];
  const empty = lines.length === 0;
  const count = cart?.count ?? 0;

  return (
    <>
      <div className="wrap" style={empty ? { gridTemplateColumns: '1fr' } : undefined}>
        <section aria-labelledby="h">
          <h1 id="h">
            <span>{words.yourCart}</span>{' '}
            <span id="n">
              {count > 0 && `${count} ${count === 1 ? words.oneItem : words.manyItems}`}
            </span>
          </h1>
          <ul className="lines" aria-busy={busy || !ready}>
            {!ready &&
              Array.from({ length: 2 }, (_, i) => (
                <li key={i} aria-hidden>
                  <figure>
                    <span className="sk" style={{ display: 'block', height: '100%' }} />
                  </figure>
                  <div className="sk-stack" style={{ alignContent: 'start' }}>
                    <i className="sk sk-line" style={{ width: '55%', height: 16 }} />
                    <i className="sk sk-line short" />
                    <i className="sk sk-line" style={{ width: 110, height: 34, marginTop: 8 }} />
                  </div>
                  <i className="sk sk-line" style={{ width: 70 }} />
                </li>
              ))}
            {ready && empty && (
              <li className="empty">
                <BagIcon />
                <p>{words.emptyCart}</p>
                <Link className="btn" href={home}>
                  {words.startShopping}
                </Link>
              </li>
            )}
            {ready &&
              lines.map((line) => {
                const to = line.slug ? `${base}/product/${line.slug}` : home;
                return (
                  <li key={line.id}>
                    <Link href={to} tabIndex={-1} aria-hidden>
                      <figure>
                        {/* eslint-disable-next-line @next/next/no-img-element -- sized by the API */}
                        {line.image && <img alt="" src={line.image} />}
                      </figure>
                    </Link>
                    <div className="info">
                      <Link href={to}>{line.name || words.gone}</Link>
                      <small>{lineDetail({ ...line, extras: [] }, words.stems).join(' · ')}</small>
                      <LineExtras line={line} price={(m) => money(like, m)} label={words.extras} />
                      {line.total === null && line.name && <small>{words.gone}</small>}
                      {line.note && (
                        <p className="note">
                          <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden>
                            <path
                              d="M4 5h16v11H9l-5 4V5Z"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.6"
                              strokeLinejoin="round"
                            />
                          </svg>
                          <span dir="auto">{line.note}</span>
                        </p>
                      )}
                      <div className="acts">
                        <div className="qty" role="group" aria-label={words.quantity}>
                          <button
                            type="button"
                            aria-label={words.less}
                            disabled={busy || line.quantity <= 1}
                            onClick={() =>
                              void change('PATCH', `/lines/${line.id}`, {
                                quantity: line.quantity - 1,
                              })
                            }
                          >
                            −
                          </button>
                          <output aria-live="polite">{line.quantity}</output>
                          <button
                            type="button"
                            aria-label={words.moreOne}
                            disabled={busy}
                            onClick={() =>
                              void change('PATCH', `/lines/${line.id}`, {
                                quantity: line.quantity + 1,
                              })
                            }
                          >
                            +
                          </button>
                        </div>
                        {line.slug && (
                          <Link className="u" href={to}>
                            {words.edit}
                          </Link>
                        )}
                        <button
                          type="button"
                          className="u"
                          disabled={busy}
                          onClick={() => void remove(line)}
                        >
                          {words.removeLine}
                        </button>
                      </div>
                    </div>
                    <p className="lp">
                      {line.ownTotal !== null && <span>{money(like, line.ownTotal)}</span>}
                      {line.ownTotal !== null && line.quantity > 1 && (
                        <small>
                          {money(like, Math.round(line.ownTotal / line.quantity))} × {line.quantity}
                        </small>
                      )}
                    </p>
                  </li>
                );
              })}
          </ul>
        </section>
        {!ready && (
          <aside className="sum" aria-hidden>
            <div className="sk-stack" style={{ gap: 16 }}>
              <i className="sk sk-line" style={{ width: '100%' }} />
              <i className="sk sk-line" style={{ width: '100%' }} />
              <i className="sk sk-line" style={{ width: '100%', height: 20 }} />
              <span className="sk" style={{ height: 54, marginTop: 8 }} />
            </div>
          </aside>
        )}
        {ready && !empty && totals && (
          <aside className="sum" aria-label={words.summary}>
            <div className="row">
              <span>{words.subtotal}</span>
              <span>{money(like, totals.subtotalMinor)}</span>
            </div>
            {totals.discountMinor > 0 && (
              <div className="row">
                <span>{cart?.couponCode ? words.giftCode : words.discount}</span>
                <span className="disc">− {money(like, totals.discountMinor)}</span>
              </div>
            )}
            <div className="row">
              <span>{words.delivery}</span>
              <span>{words.atCheckout}</span>
            </div>
            <div className="row tot">
              <span>{words.total}</span>
              <span>{money(like, totals.totalMinor)}</span>
            </div>
            <Link className="btn wide" href={`${base}/checkout`}>
              <span>{words.checkout}</span>
              <Arrow />
            </Link>
            <div className="code">
              <p className="codehead">
                {words.giftCode}
                {cart?.couponCode && ` · ${cart.couponCode}`}
              </p>
              <form onSubmit={(e) => void apply(e)}>
                <label className="vh" htmlFor="codein">
                  {words.giftCode}
                </label>
                <input
                  id="codein"
                  autoComplete="off"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
                <button type="submit" className="btn" disabled={busy}>
                  {words.apply}
                </button>
              </form>
              <p className={`msg ${codeMessage?.ok ? 'ok' : 'no'}`} role="status">
                {codeMessage?.text}
              </p>
              {cart?.couponCode && (
                <button
                  type="button"
                  className="u"
                  onClick={() => {
                    setCodeMessage(null);
                    setCode('');
                    void change('DELETE', '/coupon');
                  }}
                >
                  {words.removeLine}
                </button>
              )}
            </div>
            <p className="paynote">
              <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden>
                <path
                  d="M5 10h14v10H5zM8 10V7a4 4 0 0 1 8 0v3"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                />
              </svg>
              <span>{words.securePayment}</span>
            </p>
            {payments}
          </aside>
        )}
      </div>
      {children}
      {ready && !empty && totals && (
        <div className="phbar">
          <div>
            <b style={{ fontWeight: 500 }}>{money(like, totals.totalMinor)}</b>
            <small>{vat}</small>
          </div>
          <Link className="btn" href={`${base}/checkout`}>
            {words.checkout}
          </Link>
        </div>
      )}
    </>
  );
}
