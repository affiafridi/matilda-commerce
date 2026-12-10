'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { callCart, onCart, onOpenCart, theCart, toast } from '@/lib/cart';
import type { CartLine } from '@/lib/cart-view';
import { money } from '@/lib/money';
import type { CartWords } from '@/lib/words';
import { lineDetail } from './cart-line-text';
import { LineExtras } from './line-extras';
import { CloseIcon } from './icons';

/** The cart drawer opened from the header. */
export function MiniCart({
  shop,
  base,
  words,
}: {
  shop: { market: string; language: string };
  base: string;
  words: CartWords;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cart = useSyncExternalStore(onCart, theCart, () => null);
  const [loading, setLoading] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const { market, language } = shop;
  useEffect(
    () =>
      onOpenCart(() => {
        if (!dialog.current?.open) dialog.current?.showModal();
        setLoading(true);
        void callCart({ market, language }, 'GET').then(() => setLoading(false));
      }),
    [market, language],
  );
  const remove = async (line: CartLine) => {
    setRemoving(line.id);
    const result = await callCart(shop, 'DELETE', `/lines/${line.id}`);
    setRemoving(null);
    if (!result.ok) {
      toast(words.failedChange);
      return;
    }
    toast(`${words.removed}: ${line.name || words.gone}`, {
      label: words.undo,
      run: () => void callCart(shop, 'POST', '/lines', line.again),
    });
  };
  const like = { currency: cart?.totals.currency ?? '', display: '0.00' };
  const close = () => dialog.current?.close();
  return (
    <dialog
      ref={dialog}
      className="drawer"
      aria-labelledby="bagh"
      onClick={(e) => e.target === dialog.current && close()}
    >
      <div className="dhead">
        <h2 id="bagh">{words.yourCart}</h2>
        <button type="button" aria-label={words.close} onClick={close}>
          <CloseIcon />
        </button>
      </div>
      <ul className="dlines">
        {cart?.lines.length ? (
          cart.lines.map((line) => (
            <li className="dline" key={line.id}>
              <figure>
                {/* eslint-disable-next-line @next/next/no-img-element -- sized by the API */}
                {line.image && <img alt="" src={line.image} />}
              </figure>
              <div>
                {line.name || words.gone}
                <small>{lineDetail({ ...line, extras: [] }, words.stems).join(' · ')}</small>
                <LineExtras line={line} price={(m) => money(like, m)} label={words.extras} />
                <small>
                  {words.qty} {line.quantity}
                </small>
                <button
                  type="button"
                  className="dremove"
                  disabled={removing === line.id}
                  onClick={() => void remove(line)}
                >
                  {words.removeLine}
                </button>
              </div>
              <span>{line.ownTotal !== null && money(like, line.ownTotal)}</span>
            </li>
          ))
        ) : loading ? (
          Array.from({ length: 2 }, (_, i) => (
            <li className="dline" key={i} aria-hidden>
              <figure>
                <span className="sk" style={{ display: 'block', height: '100%' }} />
              </figure>
              <div className="sk-stack" style={{ alignContent: 'start' }}>
                <i className="sk sk-line" />
                <i className="sk sk-line short" />
                <i className="sk sk-line" style={{ width: 90, height: 24, marginTop: 6 }} />
              </div>
              <i className="sk sk-line" style={{ width: 56 }} />
            </li>
          ))
        ) : (
          <li className="muted" style={{ padding: '32px 0' }}>
            {words.emptyCart}
          </li>
        )}
      </ul>
      {!!cart?.lines.length && (
        <div className="dfoot">
          <div className="row">
            <span>{words.subtotal}</span>
            <b style={{ fontWeight: 500 }}>{money(like, cart.totals.subtotalMinor)}</b>
          </div>
          <Link className="btn wide" href={`${base}/checkout`} onClick={close}>
            {words.checkout}
          </Link>
          <Link className="btn line wide" href={`${base}/cart`} onClick={close}>
            {words.viewCart}
          </Link>
        </div>
      )}
    </dialog>
  );
}
