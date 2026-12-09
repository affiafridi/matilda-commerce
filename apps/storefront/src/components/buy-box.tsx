'use client';

import { useEffect, useRef, useState } from 'react';
import { addToCart, type CartAdd, flyToCart, openCart, toast } from '@/lib/cart';
import { money } from '@/lib/money';
import type { ProductDetail } from '@/lib/types';
import type { BuyWords } from '@/lib/words';
import { ExtrasDialog } from './extras-dialog';
import { variationLabel } from './variation-label';

/** Price, size, card message, quantity and the add button of the product page. */
export function BuyBox({
  product,
  shop,
  vat,
  words,
}: {
  product: ProductDetail;
  shop: { market: string; language: string };
  vat: string;
  words: BuyWords;
}) {
  const [at, setAt] = useState(0);
  const [quantity, setQuantity] = useState(Math.max(1, product.minQuantity));
  const [message, setMessage] = useState('');
  const [writing, setWriting] = useState(false);
  const [extras, setExtras] = useState(false);
  const [done, setDone] = useState(false);
  const [follow, setFollow] = useState(false);
  const cta = useRef<HTMLDivElement>(null);

  const size = product.variations[at];
  const price = size?.price ?? product.price;
  const total = price.amount * quantity;
  const blocked = product.type === 'BUNDLE' || product.options.some((o) => o.required);

  // On phones the add button follows once the main one has scrolled away.
  useEffect(() => {
    const el = cta.current;
    if (!el) return;
    const watch = new IntersectionObserver(([e]) =>
      setFollow(!!e && !e.isIntersecting && e.boundingClientRect.top < 0),
    );
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const add = async (addOns: CartAdd['addOns'], note: string) => {
    setExtras(false);
    const ok = await addToCart(shop, {
      productId: product.id,
      variationId: size?.id,
      quantity,
      note: note || undefined,
      addOns,
    });
    toast(
      ok ? `${product.name} · ${words.added}` : words.failed,
      ok ? { label: words.viewCart, run: openCart } : undefined,
    );
    if (!ok) return;
    flyToCart(document.querySelector('.slides img'));
    setDone(true);
    window.setTimeout(() => setDone(false), 1400);
  };
  const press = () => (product.addons.length ? setExtras(true) : void add([], message.trim()));

  return (
    <>
      <p className="pr">
        <span id="price">{money(price, price.amount)}</span>
        <small>{vat}</small>
      </p>
      {product.variations.length > 1 && (
        <div className="grp">
          <div className="lab">
            <b>{words.size}</b>
          </div>
          <div className="sizes">
            {product.variations.map((v, i) => (
              <button
                key={v.id}
                type="button"
                className="size"
                aria-pressed={at === i}
                onClick={() => setAt(i)}
              >
                <span>{variationLabel(v, words)}</span>
                <small>{money(v.price, v.price.amount)}</small>
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="grp">
        <button
          type="button"
          className="msgbtn"
          aria-expanded={writing}
          aria-controls="msg"
          onClick={() => setWriting(!writing)}
        >
          <b>{words.cardMessage}</b>
          <span className="muted">{words.free}</span>
        </button>
        <div className="msg" id="msg" hidden={!writing}>
          <label className="vh" htmlFor="msgtext">
            {words.cardMessage}
          </label>
          <textarea
            id="msgtext"
            maxLength={200}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
          <div className="msgfoot">
            <div className="ideas">
              {words.ideas.map((idea) => (
                <button key={idea} type="button" onClick={() => setMessage(`${idea}, `)}>
                  {idea}
                </button>
              ))}
            </div>
            <span>{message.length}/200</span>
          </div>
        </div>
      </div>
      <div className="cta" ref={cta}>
        <div className="qty" role="group" aria-label={words.quantity}>
          <button
            type="button"
            aria-label={words.less}
            onClick={() => setQuantity(Math.max(product.minQuantity, 1, quantity - 1))}
          >
            −
          </button>
          <output aria-live="polite">{quantity}</output>
          <button
            type="button"
            aria-label={words.more}
            onClick={() => setQuantity(Math.min(product.maxQuantity ?? 20, quantity + 1))}
          >
            +
          </button>
        </div>
        <button
          type="button"
          className={done ? 'btn ok' : 'btn'}
          disabled={blocked || done}
          onClick={press}
        >
          {done ? (
            '✓'
          ) : (
            <>
              {words.addToCart}
              <span>· {money(price, total)}</span>
            </>
          )}
        </button>
      </div>
      {blocked && <p className="when">{words.notOnline}</p>}
      <div className={follow ? 'sticky on' : 'sticky'} inert={!follow}>
        <div>
          <b style={{ fontWeight: 500 }}>{product.name}</b>
          <small>{money(price, total)}</small>
        </div>
        <button type="button" className="btn" disabled={blocked} onClick={press}>
          {words.addToCart}
        </button>
      </div>
      {extras && (
        <ExtrasDialog
          groups={product.addons}
          base={total}
          like={price}
          note={message.trim()}
          words={words}
          onClose={() => setExtras(false)}
          onAdd={(addOns, note) => void add(addOns, note)}
        />
      )}
    </>
  );
}
