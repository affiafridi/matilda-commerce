'use client';

import { NOTE_KEY } from '@/lib/card';
import { useEffect, useRef, useState } from 'react';
import { addToCart, type CartAdd, flyToCart, openCartSoon, toast } from '@/lib/cart';
import { money } from '@/lib/money';
import type { ProductDetail } from '@/lib/types';
import type { BuyWords, CheckoutWords } from '@/lib/words';
import { ExtrasDialog } from './extras-dialog';
import { ProductDelivery } from './product-delivery';
import { variationLabel } from './variation-label';

/** Price, size, card message, quantity and the add button of the product page. */
export function BuyBox({
  product,
  shop,
  vat,
  words,
  delivery,
}: {
  product: ProductDetail;
  shop: { market: string; language: string };
  vat: string;
  words: BuyWords;
  delivery?: {
    timeZone: string;
    cities: Array<{ id: string; code: string }>;
    words: CheckoutWords;
  };
}) {
  const [at, setAt] = useState(0);
  const [quantity, setQuantity] = useState(Math.max(1, product.minQuantity));
  const [message, setMessage] = useState('');
  const changeNote = (text: string) => {
    setMessage(text);
    // Kept for checkout, where it is the order note (free, separate from a written card).
    if (text.trim()) localStorage.setItem(NOTE_KEY, text.trim());
    else localStorage.removeItem(NOTE_KEY);
  };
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
    if (!ok) {
      toast(words.failed);
      return;
    }
    flyToCart(document.querySelector('.slides img'));
    // The cart opens once the photo has landed in it, so the visitor sees what was added.
    openCartSoon();
    setDone(true);
    window.setTimeout(() => setDone(false), 1400);
  };
  const press = () => (product.addons.length ? setExtras(true) : void add([], ''));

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
      {delivery && product.type !== 'BUNDLE' && (
        <ProductDelivery
          shop={shop}
          timeZone={delivery.timeZone}
          cities={delivery.cities}
          line={{ productId: product.id, variationId: size?.id, quantity }}
          words={delivery.words}
        />
      )}
      <div className="grp">
        <button
          type="button"
          className="msgbtn"
          aria-expanded={writing}
          aria-controls="msg"
          onClick={() => setWriting(!writing)}
        >
          <b>{words.addNote}</b>
        </button>
        <div className="msg" id="msg" hidden={!writing}>
          <label className="vh" htmlFor="msgtext">
            {words.addNote}
          </label>
          <textarea
            id="msgtext"
            maxLength={200}
            value={message}
            onChange={(e) => changeNote(e.target.value)}
          />
          <div className="msgfoot">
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
          note=""
          words={words}
          onClose={() => setExtras(false)}
          onAdd={(addOns, note) => void add(addOns, note)}
        />
      )}
    </>
  );
}
