'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { callCart, onCart, onOpenCart, theCart } from '@/lib/cart';
import { money } from '@/lib/money';
import type { CartWords } from '@/lib/words';
import { lineDetail } from './cart-line-text';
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
                <small>{lineDetail(line, words.stems).join(' · ')}</small>
                <small>
                  {words.qty} {line.quantity}
                </small>
              </div>
              <span>{line.total !== null && money(like, line.total)}</span>
            </li>
          ))
        ) : (
          <li className="muted" style={{ padding: '32px 0' }}>
            {loading ? words.loading : words.emptyCart}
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
