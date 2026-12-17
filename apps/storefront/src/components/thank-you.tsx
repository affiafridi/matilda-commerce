'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { toast } from '@/lib/cart';
import type { CheckoutWords } from '@/lib/words';
import { placedOrder } from './placed-order';

const PETALS = ['#eab0c0', '#f3c3a4', '#f4dfe4', '#e7d3c0'];
const never = () => () => {};

/** Offers a guest an account with the email they just gave; the order joins it once they confirm. */
function CreateAccount({
  market,
  contact,
  words,
}: {
  market: string;
  contact: { name: string; email: string; phone: string };
  words: CheckoutWords;
}) {
  const [password, setPassword] = useState('');
  const [state, setState] = useState<'' | 'busy' | 'done' | 'weak' | 'failed'>('');

  async function create(event: FormEvent) {
    event.preventDefault();
    setState('busy');
    try {
      const res = await fetch(`/api/v1/customer/auth/register?${new URLSearchParams({ market })}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: contact.email.trim().toLowerCase(),
          password,
          fullName: contact.name.trim(),
          ...(contact.phone.trim() && {
            phone: `+971${contact.phone.replace(/\D/g, '').replace(/^0+/, '')}`,
          }),
          marketingConsent: false,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { code?: string };
      if (res.status === 202) setState('done');
      else setState(body.code === 'WEAK_PASSWORD' ? 'weak' : 'failed');
    } catch {
      setState('failed');
    }
  }

  return (
    <section className="acct-offer">
      <h2>{words.acctH}</h2>
      {state === 'done' ? (
        <p role="status">{words.acctDone}</p>
      ) : (
        <form onSubmit={(e) => void create(e)}>
          <p>{words.acctP}</p>
          <p className="mail" dir="ltr">
            {contact.email}
          </p>
          <label className="field">
            <span>{words.acctPw}</span>
            <input
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <small>{words.acctHint}</small>
          </label>
          {(state === 'weak' || state === 'failed') && (
            <p className="miss" role="alert">
              {state === 'weak' ? words.acctWeak : words.acctTaken}
            </p>
          )}
          <button className="btn line" disabled={state === 'busy' || password.length < 10}>
            {words.acctBtn}
          </button>
        </form>
      )}
    </section>
  );
}

export function ThankYou({
  base,
  home,
  tracking,
  signedIn,
  market,
  words,
}: {
  base: string;
  home: string;
  /** False when the market has switched order tracking off. */
  tracking: boolean;
  /** A signed-in customer already has this order in their account. */
  signedIn: boolean;
  market: string;
  words: CheckoutWords;
}) {
  const router = useRouter();
  const order = useSyncExternalStore(never, placedOrder, () => null);
  const petals = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!placedOrder()) router.replace(home);
  }, [home, router]);

  // A few petals drift down once; the stylesheet hides them for visitors who prefer less motion.
  const number = order?.number;
  useEffect(() => {
    const box = petals.current;
    if (!box) return;
    box.replaceChildren(
      ...Array.from({ length: 16 }, (_, i) => {
        const petal = document.createElement('i');
        petal.style.left = `${5 + Math.random() * 90}%`;
        petal.style.background = PETALS[i % PETALS.length] ?? '';
        petal.style.setProperty('--x', `${(Math.random() - 0.5) * 160}px`);
        petal.style.setProperty('--r', `${Math.random() * 540}deg`);
        petal.style.animationDuration = `${4 + Math.random() * 3}s`;
        petal.style.animationDelay = `${0.6 + Math.random() * 1.8}s`;
        return petal;
      }),
    );
  }, [number]);

  if (!order) return null;
  return (
    <div className="ty">
      <div className="petals" ref={petals} aria-hidden="true" />
      <svg className="tick" viewBox="0 0 76 76" aria-hidden="true">
        <circle cx="38" cy="38" r="36" fill="none" stroke="var(--green)" strokeWidth="1.5" />
        <path
          d="m24 39 9 9 19-20"
          fill="none"
          stroke="var(--green)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <h1>{words.thanks}</h1>
      <p className="no">
        <span>{words.order}</span> <b dir="ltr">{order.number}</b>
        <button
          type="button"
          aria-label={words.copy}
          onClick={() =>
            void navigator.clipboard?.writeText(order.number).then(() => toast(words.copied))
          }
        >
          <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
            <rect x="8" y="8" width="12" height="12" fill="none" stroke="currentColor" />
            <path d="M16 8V4H4v12h4" fill="none" stroke="currentColor" />
          </svg>
        </button>
      </p>

      <ol className="steps" aria-label={words.progress}>
        <li className="on" aria-current="step">
          {words.received}
        </li>
        <li className="next">{words.arranging}</li>
        <li>{words.onWay}</li>
        <li>{words.delivered}</li>
      </ol>

      <div className="card2">
        <div>
          <h2>{words.deliverTo}</h2>
          <p>
            {order.name}
            <br />
            <span className="muted">{order.address}</span>
          </p>
        </div>
        <div>
          <h2>{words.whenShort}</h2>
          <p>{order.when}</p>
        </div>
        {order.message && (
          <div style={{ gridColumn: '1/-1' }}>
            <h2>{words.card}</h2>
            <p className="q">“{order.message}”</p>
          </div>
        )}
        <div className="items">
          {order.lines.map((line) => (
            <div className="it" key={line.id}>
              <figure>
                {/* eslint-disable-next-line @next/next/no-img-element -- a small thumbnail */}
                {line.image && <img src={line.image} alt="" />}
              </figure>
              <div>
                {line.name}
                {line.quantity > 1 && ` × ${line.quantity}`}
                <small>{line.detail}</small>
              </div>
              <span>{line.total}</span>
            </div>
          ))}
        </div>
        <p className="paid">
          <span>{words.payOnDelivery}</span>
          <b style={{ fontWeight: 500 }}>{order.total}</b>
        </p>
      </div>

      {!signedIn && <CreateAccount market={market} contact={order.contact} words={words} />}

      <div className="ctas">
        {tracking && (
          <Link className="btn" href={`${base}/track`}>
            {words.trackOrder}
          </Link>
        )}
        <Link className={tracking ? 'btn line' : 'btn'} href={home}>
          {words.shopMore}
        </Link>
      </div>
    </div>
  );
}
