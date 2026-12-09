'use client';

import { useRouter } from 'next/navigation';
import {
  type FormEvent,
  type InputHTMLAttributes,
  type ReactNode,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { callCart, onCart, theCart } from '@/lib/cart';
import { money } from '@/lib/money';
import type { CheckoutWords } from '@/lib/words';
import { lineDetail } from './cart-line-text';
import { type PlacedOrder, rememberOrder } from './placed-order';
import { addDays, dayText, slotText, todayIn } from '@/lib/dates';
import { type Days, DeliveryPicker, type Slot, type When } from './delivery-picker';

const EMPTY = {
  rname: '',
  rphone: '',
  city: '',
  area: '',
  addr: '',
  note: '',
  msg: '',
  from: '',
  name: '',
  email: '',
  phone: '',
};
type Field = keyof typeof EMPTY;

/** What each step must hold before moving on. */
const REQUIRED: Field[][] = [
  ['rname', 'rphone', 'area', 'addr'],
  [],
  [],
  ['name', 'email', 'phone'],
  [],
];

interface Totals {
  currency: string;
  subtotalMinor: number;
  discountMinor: number;
  deliveryFeeMinor: number;
  totalMinor: number;
}
interface Placed {
  id: string;
  number: string;
  totalMinor: number;
}

/** What to say for the API's refusals. */
const PROBLEMS: Record<string, keyof CheckoutWords> = {
  DELIVERY_UNAVAILABLE: 'noDelivery',
  SLOT_UNAVAILABLE: 'slotGone',
  HOLD_EXPIRED: 'slotGone',
  BELOW_MINIMUM_ORDER: 'belowMin',
  INSUFFICIENT_STOCK: 'noStock',
  TOTAL_CHANGED: 'totalChanged',
  COD_NOT_AVAILABLE: 'noCod',
};

export function Checkout({
  shop,
  timeZone,
  base,
  cities,
  words,
}: {
  shop: { market: string; language: string };
  timeZone: string;
  base: string;
  cities: Array<{ id: string; code: string; name: string }>;
  words: CheckoutWords;
}) {
  const router = useRouter();
  const cart = useSyncExternalStore(onCart, theCart, () => null);
  const [values, setValues] = useState({ ...EMPTY, city: cities[0]?.id ?? '' });
  const [anonymous, setAnonymous] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [step, setStep] = useState(0);
  const [done, setDone] = useState(0);
  const [days, setDays] = useState<Days | null>(null);
  const [when, setWhen] = useState<When | null>(null);
  const [totals, setTotals] = useState<Totals | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const key = useRef('');
  const order = useRef<Placed | null>(null);
  const { market, language } = shop;
  const today = todayIn(timeZone);

  // Start from the city chosen in the shop's header.
  useEffect(() => {
    const saved = localStorage.getItem('mf-city');
    const city = cities.find((c) => c.code === saved)?.id;
    if (city) queueMicrotask(() => setValues((v) => ({ ...v, city })));
  }, [cities]);

  useEffect(() => {
    void callCart({ market, language }, 'GET').then((result) => {
      const found = theCart();
      if (result.ok && !found?.lines.length) {
        router.replace(`${base}/cart`);
        return;
      }
      const note = found?.lines.find((l) => l.note)?.note;
      if (note) setValues((v) => ({ ...v, msg: v.msg || note }));
    });
  }, [market, language, base, router]);

  const post = async <T,>(path: string, body: object) => {
    const query = new URLSearchParams({ market });
    const res = await fetch(`/api/v1/checkout/${path}?${query}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = (await res.json()) as T & { code?: string };
    if (!res.ok) throw new Error(data.code ?? 'FAILED');
    return data;
  };

  /** The days and times this cart can reach the chosen city. */
  const findTimes = async () => {
    const lines = (theCart()?.lines ?? []).map((l) => {
      const { productId, variationId, quantity } = l.again as {
        productId: string;
        variationId?: string;
        quantity: number;
      };
      return { productId, variationId, quantity };
    });
    const pages = await Promise.all(
      [0, 31].map((offset) =>
        post<{ dates: Array<{ date: string; slots: Slot[] }> }>('availability', {
          areaId: values.city,
          lines,
          from: addDays(today, offset),
          days: 31,
        }),
      ),
    );
    const found: Days = new Map(pages.flatMap((p) => p.dates.map((d) => [d.date, d.slots])));
    const first = pages.flatMap((p) => p.dates)[0];
    const slot = first?.slots[0];
    if (!first || !slot) throw new Error('DELIVERY_UNAVAILABLE');
    setDays(found);
    setWhen((old) =>
      old && found.get(old.date)?.some((s) => s.slotId === old.slotId)
        ? old
        : { date: first.date, slotId: slot.slotId },
    );
  };

  const explain = async (error: unknown) => {
    const code = error instanceof Error ? error.message : '';
    setProblem(words[PROBLEMS[code] ?? 'failed']);
    // The chosen time went: fetch the free ones again and go back to choosing.
    if (code === 'SLOT_UNAVAILABLE' || code === 'HOLD_EXPIRED') {
      await findTimes().catch(() => setDays(null));
      setStep(1);
    }
  };

  const set = (field: Field, value: string) => {
    setValues((v) => ({ ...v, [field]: value }));
    setErrors((e) => ({ ...e, [field]: undefined }));
    setTotals(null);
    if (field === 'city') {
      setDays(null);
      setDone(0);
    }
  };

  const check = (i: number) => {
    const bad: Partial<Record<Field, string>> = {};
    for (const field of REQUIRED[i] ?? []) {
      const value = values[field].trim();
      if (!value) bad[field] = words.required;
      else if (field === 'email' && !/^\S+@\S+\.\S+$/.test(value)) bad[field] = words.badEmail;
      else if ((field === 'phone' || field === 'rphone') && !/^[0-9 ()-]{6,20}$/.test(value))
        bad[field] = words.badPhone;
    }
    setErrors(bad);
    const first = Object.keys(bad)[0];
    if (first) form.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
    return !first;
  };

  const details = () => {
    const message = values.msg.trim();
    const signed = message && values.from.trim() && !anonymous;
    return {
      contact: { name: values.name, email: values.email, phone: `+971 ${values.phone}` },
      recipient: { name: values.rname, phone: `+971 ${values.rphone}` },
      address: { areaId: values.city, line1: values.addr, city: values.area, notes: values.note },
      delivery: { date: when?.date, slotId: when?.slotId },
      giftMessage: signed ? `${message}\n— ${values.from.trim()}` : message,
      anonymousGift: anonymous,
    };
  };

  /** Holds the stock and the time, and gets the total the shop will charge. */
  const hold = async () => {
    const started = await post<{ quote: { totals: Totals } }>('start', details());
    setTotals(started.quote.totals);
    return started.quote.totals;
  };

  const next = async (i: number) => {
    if (!check(i)) return;
    setProblem('');
    setBusy(true);
    try {
      if (i === 0 && !days) await findTimes();
      if (i === 3) await hold();
      setDone((d) => Math.max(d, i + 1));
      setStep(i + 1);
    } catch (error) {
      await explain(error);
    }
    setBusy(false);
  };

  /** What the thank-you page shows, kept in this tab only. */
  const receipt = (done: Placed): PlacedOrder => {
    const slot = when && days?.get(when.date)?.find((s) => s.slotId === when.slotId);
    const city = cities.find((c) => c.id === values.city)?.name ?? '';
    return {
      number: done.number,
      name: values.rname,
      address: [values.addr, values.area, city].join(', '),
      when:
        when && slot
          ? `${dayText(language, words, today, when.date)}, ${slotText(language, slot)}`
          : '',
      message: details().giftMessage,
      total: price(done.totalMinor),
      lines: (theCart()?.lines ?? []).map((line) => ({
        id: line.id,
        name: line.name,
        image: line.image,
        quantity: line.quantity,
        detail: lineDetail(line, words.stems).join(' · '),
        total: line.total === null ? '' : price(line.total),
      })),
    };
  };

  const place = async (event: FormEvent) => {
    event.preventDefault();
    if (step < 4) {
      await next(step);
      return;
    }
    setProblem('');
    setBusy(true);
    try {
      if (!order.current) {
        const shown = totals?.totalMinor;
        const held = await hold();
        if (shown !== undefined && held.totalMinor !== shown) throw new Error('TOTAL_CHANGED');
        key.current ||= crypto.randomUUID();
        const placed = await post<{ order: { id: string; number: string } }>('orders', {
          ...details(),
          idempotencyKey: key.current,
          expectedTotalMinor: held.totalMinor,
        });
        order.current = { ...placed.order, totalMinor: held.totalMinor };
      }
      await post(`orders/${order.current.id}/payment/cod`, {});
      rememberOrder(receipt(order.current));
      router.replace(`${base}/orders/thank-you`);
      void callCart(shop, 'GET');
      // The covering spinner stays until the next page is there.
      return;
    } catch (error) {
      await explain(error);
    }
    setBusy(false);
  };

  const like = { currency: totals?.currency ?? cart?.totals.currency ?? '', display: '0.00' };
  const price = (minor: number) => money(like, minor);

  const slot = when && days?.get(when.date)?.find((s) => s.slotId === when.slotId);
  const subtotal = totals?.subtotalMinor ?? cart?.totals.subtotalMinor ?? 0;
  const discount = totals?.discountMinor ?? cart?.totals.discountMinor ?? 0;
  const slotFee = slot
    ? slot.freeOverMinor !== null && subtotal - discount >= slot.freeOverMinor
      ? 0
      : slot.feeMinor
    : null;
  const fee = totals?.deliveryFeeMinor ?? slotFee;
  const total = totals?.totalMinor ?? subtotal - discount + (fee ?? 0);
  const cityName = cities.find((c) => c.id === values.city)?.name ?? '';

  const summaries = [
    `${values.rname} · ${values.area}, ${cityName}`,
    when && slot
      ? `${dayText(language, words, today, when.date)}, ${slotText(language, slot)}`
      : '',
    values.msg ? `“${values.msg}”` : words.noMessage,
    values.email,
  ];

  const input = (
    field: Field,
    label: string,
    props: InputHTMLAttributes<HTMLInputElement> = {},
  ) => (
    <label className={`field${errors[field] ? ' err' : ''}`}>
      <span>{label}</span>
      <input
        name={field}
        value={values[field]}
        onChange={(e) => set(field, e.target.value)}
        aria-invalid={!!errors[field]}
        {...props}
      />
      {errors[field] && <span className="msg">{errors[field]}</span>}
    </label>
  );

  const phone = (field: 'phone' | 'rphone') => (
    <div className={`field${errors[field] ? ' err' : ''}`}>
      <span id={`${field}-label`}>{words.mobile}</span>
      <div className="phone" dir="ltr">
        <input value="+971" aria-label={words.countryCode} readOnly tabIndex={-1} />
        <input
          name={field}
          inputMode="tel"
          autoComplete={field === 'phone' ? 'tel-national' : 'off'}
          aria-labelledby={`${field}-label`}
          aria-invalid={!!errors[field]}
          value={values[field]}
          onChange={(e) => set(field, e.target.value)}
        />
      </div>
      {errors[field] && <span className="msg">{errors[field]}</span>}
    </div>
  );

  const section = (i: number, title: string, body: ReactNode) => {
    const isDone = i < done && i !== step;
    return (
      <section className={`step${i === step ? ' cur' : ''}${isDone ? ' done' : ''}`}>
        <h2 className="shh">
          <button
            type="button"
            className="sh"
            aria-expanded={i === step}
            onClick={() => i <= done && setStep(i)}
          >
            <i>
              <span>{i + 1}</span>
            </i>
            <span className="st">{title}</span>
            <span className="sum1">{isDone ? summaries[i] : ''}</span>
            {isDone && <span className="ed u">{words.edit}</span>}
          </button>
        </h2>
        {i === step && (
          <div className="sb">
            {body}
            {problem && (
              <p className="check-err" role="alert">
                {problem}
              </p>
            )}
            {i < 4 && (
              <button type="button" className="btn" disabled={busy} onClick={() => void next(i)}>
                {words.next}
              </button>
            )}
          </div>
        )}
      </section>
    );
  };

  return (
    <div className="co">
      <h1 className="vh">{words.title}</h1>
      <form ref={form} noValidate onSubmit={(e) => void place(e)}>
        {section(
          0,
          words.recipient,
          <>
            <div className="two">
              {input('rname', words.name, { autoComplete: 'off', maxLength: 120 })}
              {phone('rphone')}
            </div>
            <div className="two">
              <label className="field">
                <span>{words.city}</span>
                <select value={values.city} onChange={(e) => set('city', e.target.value)}>
                  {cities.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              {input('area', words.area, { maxLength: 100 })}
            </div>
            {input('addr', words.address, { maxLength: 200 })}
            {input('note', words.note, { maxLength: 300 })}
          </>,
        )}
        {section(
          1,
          words.when,
          days && when && (
            <DeliveryPicker
              language={language}
              words={words}
              today={today}
              days={days}
              value={when}
              onChange={(value) => {
                setWhen(value);
                setTotals(null);
                setProblem('');
              }}
            />
          ),
        )}
        {section(
          2,
          words.card,
          <>
            <label className="field">
              <span>{words.message}</span>
              <textarea
                maxLength={200}
                value={values.msg}
                onChange={(e) => set('msg', e.target.value)}
              />
            </label>
            {input('from', words.from, { maxLength: 80 })}
            <label className="switch">
              <input
                type="checkbox"
                checked={anonymous}
                onChange={(e) => setAnonymous(e.target.checked)}
              />
              <i />
              <span>{words.anon}</span>
            </label>
          </>,
        )}
        {section(
          3,
          words.you,
          <>
            {input('name', words.yourName, { autoComplete: 'name', maxLength: 120 })}
            <div className="two">
              {input('email', words.email, { type: 'email', autoComplete: 'email' })}
              {phone('phone')}
            </div>
          </>,
        )}
        {section(
          4,
          words.payment,
          <>
            <div className="pays" role="radiogroup" aria-label={words.payment}>
              <label className="pay1">
                <input type="radio" name="pay" defaultChecked />
                <span>
                  {words.cod}
                  <small>{words.codNote}</small>
                </span>
              </label>
            </div>
            <button type="submit" className="btn place" disabled={busy}>
              {words.place} <span>· {price(total)}</span>
            </button>
            <p className="terms">{words.terms}</p>
          </>,
        )}
      </form>

      <aside className="osum" data-open={open} aria-label={words.summary}>
        <button type="button" className="ohead" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span>
            {words.summary}
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
              <path d="m2 3.5 3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.2" />
            </svg>
          </span>
          <b style={{ fontWeight: 500 }}>{cart && price(total)}</b>
        </button>
        <div className="obody">
          {cart?.lines.map((line) => (
            <div className="oline" key={line.id}>
              <figure>
                {/* eslint-disable-next-line @next/next/no-img-element -- a small thumbnail */}
                {line.image && <img src={line.image} alt="" />}
                {line.quantity > 1 && <b>{line.quantity}</b>}
              </figure>
              <div>
                {line.name}
                <small>{lineDetail(line, words.stems).join(' · ')}</small>
              </div>
              <span>{line.total !== null && price(line.total)}</span>
            </div>
          ))}
          {cart && (
            <div className="rows">
              <div className="row">
                <span>{words.subtotal}</span>
                <span>{price(subtotal)}</span>
              </div>
              {discount > 0 && (
                <div className="row">
                  <span>{words.discount}</span>
                  <span>− {price(discount)}</span>
                </div>
              )}
              <div className="row">
                <span>{words.delivery}</span>
                <span>{fee === null ? '—' : price(fee)}</span>
              </div>
              <div className="row tot">
                <span>{words.total}</span>
                <span>{price(total)}</span>
              </div>
            </div>
          )}
        </div>
      </aside>

      {busy && step === 4 && (
        <div className="busy" role="status">
          <div className="spin" />
          <span className="vh">{words.placing}</span>
        </div>
      )}
    </div>
  );
}
