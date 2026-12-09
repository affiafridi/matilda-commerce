'use client';

import { useEffect, useRef, useState } from 'react';
import { quickProduct } from '@/lib/actions';
import { addToCart, type CartAdd, flyToCart, openCart, toast } from '@/lib/cart';
import { money } from '@/lib/money';
import type { ProductDetail } from '@/lib/types';
import type { BuyWords } from '@/lib/words';
import { ExtrasDialog } from './extras-dialog';
import { Chevron, CloseIcon, PlusIcon } from './icons';
import { variationLabel } from './variation-label';

/** The "+" or "N options" button of a card: choose a size, then the add-ons. */
export function CardAdd({
  slug,
  name,
  options,
  language,
  market,
  href,
  words,
}: {
  slug: string;
  name: string;
  options: number;
  language: string;
  market: string;
  href: string;
  words: BuyWords;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const [product, setProduct] = useState<ProductDetail | null>(null);
  const [step, setStep] = useState<'size' | 'extras' | null>(null);
  const [at, setAt] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [busy, setBusy] = useState(false);

  const size = product?.variations[at];
  const price = size?.price ?? product?.price;

  const add = async (
    p: ProductDetail,
    variationId: string | undefined,
    n: number,
    addOns: CartAdd['addOns'],
    note: string,
  ) => {
    setStep(null);
    const photo = button.current?.closest('.ph')?.querySelector('img') ?? null;
    const ok = await addToCart(
      { market, language },
      {
        productId: p.id,
        variationId,
        quantity: n,
        note: note || undefined,
        addOns,
      },
    );
    if (ok) flyToCart(photo);
    toast(
      ok ? `${p.name} · ${words.added}` : words.failed,
      ok ? { label: words.viewCart, run: openCart } : undefined,
    );
  };

  const open = async () => {
    setBusy(true);
    const found = await quickProduct(language, slug).catch(() => null);
    setBusy(false);
    // Anything this window cannot ask for is chosen on the product's own page.
    if (!found || found.type === 'BUNDLE' || found.options.some((o) => o.required)) {
      window.location.assign(href);
      return;
    }
    setProduct(found);
    setAt(0);
    setQuantity(Math.max(1, found.minQuantity));
    if (found.variations.length > 1) setStep('size');
    else if (found.addons.length) setStep('extras');
    else void add(found, found.variations[0]?.id, Math.max(1, found.minQuantity), [], '');
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        className={options > 1 ? 'cadd opts' : 'cadd'}
        aria-haspopup="dialog"
        aria-label={
          options > 1 ? `${name}: ${options} ${words.options}` : `${words.addToCart}: ${name}`
        }
        disabled={busy}
        onClick={() => void open()}
      >
        {options > 1 ? (
          <>
            {options} {words.options}
            <Chevron size={12} />
          </>
        ) : (
          <PlusIcon />
        )}
      </button>
      {step === 'size' && product && price && (
        <SizeDialog onClose={() => setStep(null)} label={product.name}>
          <figure>
            {/* eslint-disable-next-line @next/next/no-img-element -- already sized by the API */}
            <img alt="" src={product.image?.urls.medium} />
          </figure>
          <div className="qbody">
            <button
              type="button"
              className="qx"
              aria-label={words.close}
              onClick={() => setStep(null)}
            >
              <CloseIcon />
            </button>
            <h2>{product.name}</h2>
            <p className="qprice" aria-live="polite">
              {money(price, price.amount)}
            </p>
            <div className="qstep">
              <fieldset>
                <legend>{words.size}</legend>
                <div className="qsizes">
                  {product.variations.map((v, i) => (
                    <label key={v.id}>
                      <input type="radio" name="qs" checked={at === i} onChange={() => setAt(i)} />
                      <span>
                        {variationLabel(v, words)}
                        <small>{money(v.price, v.price.amount)}</small>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="qact">
                <div className="qty">
                  <button
                    type="button"
                    aria-label={words.less}
                    onClick={() => setQuantity(Math.max(product.minQuantity, 1, quantity - 1))}
                  >
                    −
                  </button>
                  <output>{quantity}</output>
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
                  className="btn"
                  onClick={() =>
                    product.addons.length
                      ? setStep('extras')
                      : void add(product, size?.id, quantity, [], '')
                  }
                >
                  {product.addons.length ? words.next : words.addToCart} ·{' '}
                  {money(price, price.amount * quantity)}
                </button>
              </div>
              <a className="u" href={href}>
                {words.details}
              </a>
            </div>
          </div>
        </SizeDialog>
      )}
      {step === 'extras' && product && price && (
        <ExtrasDialog
          groups={product.addons}
          base={price.amount * quantity}
          like={price}
          note=""
          words={words}
          onBack={product.variations.length > 1 ? () => setStep('size') : undefined}
          onClose={() => setStep((s) => (s === 'extras' ? null : s))}
          onAdd={(addOns, note) => void add(product, size?.id, quantity, addOns, note)}
        />
      )}
    </>
  );
}

function SizeDialog({
  label,
  onClose,
  children,
}: {
  label: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
    return () => el?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="quick"
      aria-label={label}
      onCancel={onClose}
      onClick={(e) => e.target === dialog.current && onClose()}
    >
      {children}
    </dialog>
  );
}
