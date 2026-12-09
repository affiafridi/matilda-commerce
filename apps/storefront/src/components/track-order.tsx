'use client';

import Link from 'next/link';
import { type CSSProperties, type FormEvent, useEffect, useRef, useState } from 'react';
import { money } from '@/lib/money';
import type { CheckoutWords } from '@/lib/words';
import { dayText, slotText, todayIn } from './delivery-picker';
import { placedOrder } from './placed-order';

/** The parts of the API's order that are shown. */
interface Order {
  number: string;
  status: string;
  paymentStatus: string;
  fulfillmentStatus: string;
  recipientName: string;
  deliveryAddress: { line1?: string; city?: string; areaId?: string } | null;
  delivery: { date: string | null; start: string | null; end: string | null };
  giftMessage: string | null;
  totals: {
    currency: string;
    discountMinor: number;
    deliveryFeeMinor: number;
    taxMinor: number;
    taxInclusive: boolean;
    totalMinor: number;
    paidMinor: number;
  };
  lines: Array<{ name: Record<string, string>; quantity: number; totalMinor: number }>;
}

/** How far along the order is: 0 received, 1 being arranged, 2 on the way, 3 delivered. */
function stage(order: Order) {
  const f = order.fulfillmentStatus;
  if (f === 'DELIVERED' || f === 'PICKED_UP' || order.status === 'COMPLETED') return 3;
  if (f === 'OUT_FOR_DELIVERY' || f === 'FAILED_DELIVERY' || f === 'RETURNED') return 2;
  return order.status === 'IN_PROGRESS' ? 1 : 0;
}

export function TrackOrder({
  market,
  language,
  timeZone,
  home,
  cities,
  words,
}: {
  market: string;
  language: string;
  timeZone: string;
  home: string;
  cities: Array<{ id: string; name: string }>;
  words: CheckoutWords;
}) {
  const [order, setOrder] = useState<Order | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const number = useRef<HTMLInputElement>(null);

  // Coming from the thank-you page, the number is already known.
  useEffect(() => {
    const placed = placedOrder();
    if (placed && number.current && !number.current.value) number.current.value = placed.number;
  }, []);

  const find = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setProblem('');
    setOrder(null);
    try {
      const res = await fetch(`/api/v1/orders/lookup?${new URLSearchParams({ market })}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ number: form.get('number'), email: form.get('email') }),
      });
      if (res.ok) setOrder((await res.json()) as Order);
      else if (res.status === 429) setProblem(words.tooMany);
      // A number or email that cannot be right is the same answer as one that is not there.
      else setProblem(res.status < 500 ? words.notFound : words.failed);
    } catch {
      setProblem(words.failed);
    }
    setBusy(false);
  };

  const steps = [words.received, words.arranging, words.onWay, words.delivered];

  const result = (o: Order) => {
    const at = stage(o);
    const like = { currency: o.totals.currency, display: '0.00' };
    const price = (minor: number) => money(like, minor);
    const { date, start, end } = o.delivery;
    const when = [
      date && dayText(language, words, todayIn(timeZone), date),
      start && end && slotText(language, { start, end }),
    ];
    const city = cities.find((c) => c.id === o.deliveryAddress?.areaId)?.name;
    const paid = o.paymentStatus === 'PAID';
    const note =
      o.status === 'CANCELLED'
        ? words.cancelled
        : ['FAILED_DELIVERY', 'RETURNED'].includes(o.fulfillmentStatus) && words.undelivered;
    const line: CSSProperties & { '--done': string } = { '--done': `${Math.max(at, 1) * 25}%` };
    return (
      <>
        <p className="no">
          <span>{words.order}</span> <b dir="ltr">{o.number}</b>
        </p>
        {note && <p className="miss">{note}</p>}
        {o.status !== 'CANCELLED' && (
          <ol className="steps" aria-label={words.progress} style={line}>
            {steps.map((label, i) => (
              <li
                key={label}
                className={i <= at ? 'on' : i === at + 1 ? 'next' : undefined}
                aria-current={i === at ? 'step' : undefined}
              >
                {label}
              </li>
            ))}
          </ol>
        )}
        <div className="card2">
          <div>
            <h2>{words.deliverTo}</h2>
            <p>
              {o.recipientName}
              <br />
              <span className="muted">
                {[o.deliveryAddress?.line1, o.deliveryAddress?.city, city]
                  .filter(Boolean)
                  .join(', ')}
              </span>
            </p>
          </div>
          <div>
            <h2>{words.whenShort}</h2>
            <p>{when.filter(Boolean).join(', ')}</p>
          </div>
          {o.giftMessage && (
            <div style={{ gridColumn: '1/-1' }}>
              <h2>{words.card}</h2>
              <p className="q">“{o.giftMessage}”</p>
            </div>
          )}
          <div className="items">
            {o.lines.map((line, i) => (
              <div className="it" key={i}>
                <div>
                  {line.name[language] ?? line.name.en}
                  {line.quantity > 1 && ` × ${line.quantity}`}
                </div>
                <span>{price(line.totalMinor)}</span>
              </div>
            ))}
            {o.totals.discountMinor > 0 && (
              <div className="it">
                <div>{words.discount}</div>
                <span>− {price(o.totals.discountMinor)}</span>
              </div>
            )}
            <div className="it">
              <div>{words.delivery}</div>
              <span>{price(o.totals.deliveryFeeMinor)}</span>
            </div>
            {!o.totals.taxInclusive && o.totals.taxMinor > 0 && (
              <div className="it">
                <div>{words.vat}</div>
                <span>{price(o.totals.taxMinor)}</span>
              </div>
            )}
          </div>
          <p className="paid">
            <span>
              {paid
                ? words.paidLabel
                : o.status === 'CANCELLED'
                  ? words.total
                  : words.payOnDelivery}
            </span>
            <b style={{ fontWeight: 500 }}>
              {price(
                paid || o.status === 'CANCELLED'
                  ? o.totals.totalMinor
                  : o.totals.totalMinor - o.totals.paidMinor,
              )}
            </b>
          </p>
        </div>
        <div className="ctas">
          <Link className="btn line" href={home}>
            {words.shopMore}
          </Link>
        </div>
      </>
    );
  };

  return (
    <div className="ty tracking">
      <h1>{words.trackTitle}</h1>
      <p className="lead">{words.trackLead}</p>
      <form className="find" onSubmit={(e) => void find(e)}>
        <label className="field">
          <span>{words.orderNumber}</span>
          <input ref={number} name="number" dir="ltr" required autoCapitalize="characters" />
        </label>
        <label className="field">
          <span>{words.email}</span>
          <input name="email" type="email" dir="ltr" required autoComplete="email" />
        </label>
        <button className="btn" disabled={busy}>
          {words.showOrder}
        </button>
      </form>
      {problem && (
        <p className="miss" role="alert">
          {problem}
        </p>
      )}
      <div aria-live="polite">{order && result(order)}</div>
    </div>
  );
}
