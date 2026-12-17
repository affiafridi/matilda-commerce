'use client';

import { NOTE_KEY } from '@/lib/card';
import { savedWhen } from '@/lib/when';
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
import { csrfToken } from '@/lib/csrf';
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
  onote: '',
  from: '',
  name: '',
  email: '',
  phone: '',
};
type Field = keyof typeof EMPTY;

/**
 * The steps, in order. The card step is there only when a card is in the cart; the last step
 * shows everything entered for one look before paying.
 */
type StepKey = 'to' | 'when' | 'card' | 'you' | 'pay';

/** What each step must hold before moving on. A card must say something: it is handwritten. */
const REQUIRED: Partial<Record<StepKey, Field[]>> = {
  to: ['rname', 'rphone', 'area', 'addr'],
  card: ['msg'],
  you: ['name', 'email', 'phone'],
};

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
  account,
  words,
}: {
  shop: { market: string; language: string };
  timeZone: string;
  base: string;
  cities: Array<{ id: string; code: string; name: string }>;
  /** The signed-in customer and their saved addresses; null for a guest. */
  account: {
    name: string;
    email: string;
    phone: string;
    addresses: Array<{
      id: string;
      label: string | null;
      recipientName: string;
      phone: string;
      line1: string;
      areaId: string;
      city: string | null;
      notes: string | null;
      isDefault: boolean;
    }>;
  } | null;
  words: CheckoutWords;
}) {
  const router = useRouter();
  const cart = useSyncExternalStore(onCart, theCart, () => null);
  const hasCard = !!cart?.lines.some((l) => l.card);
  const steps: StepKey[] = hasCard
    ? ['to', 'when', 'card', 'you', 'pay']
    : ['to', 'when', 'you', 'pay'];
  const last = steps.length - 1;
  const at = (key: StepKey) => steps.indexOf(key);
  const local = (phone: string) => phone.replace(/^\+971\s*/, '');
  const fromAddress = (a: NonNullable<typeof account>['addresses'][number]) => ({
    rname: a.recipientName,
    rphone: local(a.phone),
    city: a.areaId,
    area: a.city || cities.find((c) => c.id === a.areaId)?.name || '',
    addr: a.line1,
    note: a.notes ?? '',
  });
  const first = account?.addresses.find((x) => x.isDefault) ?? account?.addresses[0];
  const [pick, setPick] = useState(first?.id ?? 'new');
  const [keep, setKeep] = useState(true);
  const [values, setValues] = useState({
    ...EMPTY,
    city: cities[0]?.id ?? '',
    ...(first ? fromAddress(first) : {}),
    ...(account ? { name: account.name, email: account.email, phone: local(account.phone) } : {}),
  });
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
  const [shown, setShown] = useState({ note: false, onote: false });
  const form = useRef<HTMLFormElement>(null);
  const key = useRef('');
  const order = useRef<Placed | null>(null);
  const { market, language } = shop;
  const today = todayIn(timeZone);

  // Start from the city chosen in the shop's header.
  useEffect(() => {
    if (first) return;
    const saved = localStorage.getItem('mf-city');
    const city = cities.find((c) => c.code === saved)?.id;
    if (city) queueMicrotask(() => setValues((v) => ({ ...v, city })));
  }, [cities, first]);

  useEffect(() => {
    void callCart({ market, language }, 'GET').then((result) => {
      const found = theCart();
      if (result.ok && !found?.lines.length) {
        router.replace(`${base}/cart`);
        return;
      }
      const card = found?.lines.find((l) => l.card && l.note)?.note;
      const note = localStorage.getItem(NOTE_KEY);
      setValues((v) => ({ ...v, msg: v.msg || card || '', onote: v.onote || note || '' }));
    });
  }, [market, language, base, router]);

  const signOut = async () => {
    await fetch(`/api/v1/customer/auth/logout?${new URLSearchParams({ market })}`, {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrfToken() },
    }).catch(() => undefined);
    window.location.reload();
  };

  const post = async <T,>(path: string, body: object) => {
    const query = new URLSearchParams({ market });
    const res = await fetch(`/api/v1/checkout/${path}?${query}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(csrfToken() && { 'X-CSRF-Token': csrfToken() }),
      },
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
    // The day and time chosen on the product page, when they still fit this city.
    const saved = savedWhen();
    const picked =
      saved &&
      cities.find((c) => c.id === values.city)?.code === saved.city &&
      found.get(saved.date)?.some((s) => s.slotId === saved.slotId)
        ? { date: saved.date, slotId: saved.slotId }
        : null;
    setWhen((old) =>
      old && found.get(old.date)?.some((s) => s.slotId === old.slotId)
        ? old
        : (picked ?? { date: first.date, slotId: slot.slotId }),
    );
  };

  const explain = async (error: unknown) => {
    const code = error instanceof Error ? error.message : '';
    setProblem(words[PROBLEMS[code] ?? 'failed']);
    // The chosen time went: fetch the free ones again and go back to choosing.
    if (code === 'SLOT_UNAVAILABLE' || code === 'HOLD_EXPIRED') {
      await findTimes().catch(() => setDays(null));
      setStep(at('when'));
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
    for (const field of REQUIRED[steps[i]!] ?? []) {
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
    // The card is written only when a card is in the cart; the note is always free.
    const message = hasCard ? values.msg.trim() : '';
    const signed = message && values.from.trim() && !anonymous;
    return {
      contact: { name: values.name, email: values.email, phone: `+971 ${values.phone}` },
      recipient: { name: values.rname, phone: `+971 ${values.rphone}` },
      address: { areaId: values.city, line1: values.addr, city: values.area, notes: values.note },
      delivery: { date: when?.date, slotId: when?.slotId },
      giftMessage: signed ? `${message}\n— ${values.from.trim()}` : message,
      anonymousGift: hasCard && anonymous,
      instructions: values.onote.trim(),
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
      if (steps[i] === 'to' && !days) await findTimes();
      if (steps[i] === 'you') await hold();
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
      contact: { name: values.name, email: values.email, phone: values.phone },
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
    if (step < last) {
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
      // A new address is kept for next time; the order is already placed, so a failure here is quiet.
      if (account && pick === 'new' && keep) {
        await fetch(`/api/v1/customer/addresses?${new URLSearchParams({ market })}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken() },
          body: JSON.stringify({
            recipientName: values.rname,
            phone: `+971 ${values.rphone}`,
            areaId: values.city,
            line1: values.addr,
            city: values.area || null,
            notes: values.note || null,
            isDefault: account.addresses.length === 0,
          }),
        }).catch(() => undefined);
      }
      localStorage.removeItem(NOTE_KEY);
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

  const whenText =
    when && slot
      ? `${dayText(language, words, today, when.date)}, ${slotText(language, slot)}`
      : '';
  const signedBy = hasCard && values.from.trim() && !anonymous ? values.from.trim() : '';

  /** One line under a finished step's title. */
  const summaries: Record<StepKey, string> = {
    to: `${values.rname} · ${values.area}, ${cityName}`,
    when: whenText,
    card: values.msg ? `“${values.msg}”` : '',
    you: values.email,
    pay: '',
  };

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

  /** An optional note: a quiet link until the customer wants it, so the form stays short. */
  const optional = (
    field: 'note' | 'onote',
    label: string,
    link: string,
    max: number,
    hint: string,
  ) =>
    shown[field] || values[field] ? (
      <label className="field">
        <span>{label}</span>
        <textarea
          name={field}
          maxLength={max}
          rows={2}
          value={values[field]}
          onChange={(e) => set(field, e.target.value)}
          autoFocus={shown[field] && !values[field]}
        />
        <small className="hint">{hint}</small>
      </label>
    ) : (
      <button
        type="button"
        className="more u"
        onClick={() => setShown((s) => ({ ...s, [field]: true }))}
      >
        + {link}
      </button>
    );

  const section = (key: StepKey, title: string, body: ReactNode) => {
    const i = at(key);
    if (i < 0) return null;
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
            <span className="sum1">{isDone ? summaries[key] : ''}</span>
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
            {i < last && (
              <button type="button" className="btn" disabled={busy} onClick={() => void next(i)}>
                {words.next}
              </button>
            )}
          </div>
        )}
      </section>
    );
  };

  /** One part of the review: what was entered, and a way back to change it. */
  const review = (key: StepKey, label: string, lines: ReactNode[]) =>
    at(key) >= 0 && (
      <div className="rv">
        <dt>{label}</dt>
        <dd>
          {lines.filter(Boolean).map((line, n) => (
            <span key={n}>{line}</span>
          ))}
        </dd>
        <button
          type="button"
          className="u"
          onClick={() => setStep(at(key))}
          aria-label={`${words.edit}: ${label}`}
        >
          {words.edit}
        </button>
      </div>
    );

  return (
    <div className="co">
      <h1 className="vh">{words.title}</h1>
      <form ref={form} noValidate onSubmit={(e) => void place(e)}>
        {section(
          'to',
          words.recipient,
          <>
            {account && account.addresses.length > 0 && (
              <fieldset className="saved">
                <legend className="vh">{words.deliverTo2}</legend>
                {account.addresses.map((a) => (
                  <label key={a.id}>
                    <input
                      type="radio"
                      name="pick"
                      checked={pick === a.id}
                      onChange={() => {
                        setPick(a.id);
                        setValues((v) => ({ ...v, ...fromAddress(a) }));
                        setErrors({});
                        setTotals(null);
                        setDays(null);
                        setDone(0);
                      }}
                    />
                    <span>
                      <b>{a.label || a.recipientName}</b>
                      {a.isDefault && <em>{words.defaultTag}</em>}
                      <p>
                        {a.recipientName} · <span dir="ltr">{a.phone}</span>
                      </p>
                      <small>
                        {[a.line1, cities.find((c) => c.id === a.areaId)?.name]
                          .filter(Boolean)
                          .join(' · ')}
                      </small>
                    </span>
                  </label>
                ))}
                <label>
                  <input
                    type="radio"
                    name="pick"
                    checked={pick === 'new'}
                    onChange={() => {
                      setPick('new');
                      setValues((v) => ({
                        ...v,
                        rname: '',
                        rphone: '',
                        area: '',
                        addr: '',
                        note: '',
                      }));
                      setTotals(null);
                      setDays(null);
                      setDone(0);
                    }}
                  />
                  <span>
                    <b>{words.newAddress}</b>
                  </span>
                </label>
              </fieldset>
            )}
            {pick !== 'new' && account ? null : (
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
                {account && (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={keep}
                      onChange={(e) => setKeep(e.target.checked)}
                    />
                    <span>{words.keepAddress}</span>
                  </label>
                )}
              </>
            )}
          </>,
        )}
        {section(
          'when',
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
          'card',
          words.card,
          <>
            <p className="hint">{words.cardHelp}</p>
            <label className={errors.msg ? 'field err' : 'field'}>
              <span>{words.message}</span>
              <textarea
                name="msg"
                required
                maxLength={200}
                rows={3}
                value={values.msg}
                aria-invalid={!!errors.msg}
                onChange={(e) => set('msg', e.target.value)}
              />
              {errors.msg && <span className="msg">{errors.msg}</span>}
            </label>
            {!anonymous && input('from', words.fromOptional, { maxLength: 80 })}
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
          'you',
          words.you,
          <>
            {account && (
              <p className="signed">
                <span>
                  {words.signedAs} <b>{account.name}</b>
                </span>
                <button type="button" className="u" onClick={() => void signOut()}>
                  {words.notYou}
                </button>
              </p>
            )}
            {input('name', words.yourName, { autoComplete: 'name', maxLength: 120 })}
            <div className="two">
              {input('email', words.email, {
                type: 'email',
                autoComplete: 'email',
                readOnly: !!account,
              })}
              {phone('phone')}
            </div>
            <small className="hint">{words.youHelp}</small>
          </>,
        )}
        {section(
          'pay',
          words.reviewPay,
          <>
            <h3 className="rvh">{words.review}</h3>
            <dl className="review">
              {review('to', words.deliverTo2, [
                values.rname,
                <bdi key="p" dir="ltr">
                  +971 {values.rphone}
                </bdi>,
                [values.addr, values.area, cityName].filter(Boolean).join(', '),
                values.note.trim(),
              ])}
              {review('when', words.when, [whenText])}
              {review('card', words.card, [
                `“${values.msg.trim()}”`,
                anonymous ? words.anon : signedBy ? `${words.from}: ${signedBy}` : '',
              ])}
              {review('you', words.you, [
                values.name,
                values.email,
                <bdi key="p" dir="ltr">
                  +971 {values.phone}
                </bdi>,
              ])}
            </dl>
            {optional('onote', words.orderNote, words.addOrderNote, 500, words.noteHelp)}
            <h3 className="rvh">{words.payment}</h3>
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
          <b style={{ fontWeight: 500 }}>
            {cart ? price(total) : <i className="sk sk-line" style={{ width: 60 }} />}
          </b>
        </button>
        <div className="obody">
          {!cart &&
            Array.from({ length: 2 }, (_, i) => (
              <div className="oline" key={i} aria-hidden>
                <figure>
                  <span className="sk" style={{ display: 'block', height: '100%' }} />
                </figure>
                <div className="sk-stack" style={{ alignContent: 'center' }}>
                  <i className="sk sk-line" />
                  <i className="sk sk-line short" />
                </div>
              </div>
            ))}
          {cart?.lines.map((line) => (
            <div className="oitem" key={line.id}>
              <div className="oline">
                <figure>
                  {/* eslint-disable-next-line @next/next/no-img-element -- a small thumbnail */}
                  {line.image && <img src={line.image} alt="" />}
                  {line.quantity > 1 && <b>{line.quantity}</b>}
                </figure>
                <div>
                  {line.name}
                  <small>{lineDetail({ ...line, extras: [] }, words.stems).join(' · ')}</small>
                </div>
                <span>{line.ownTotal !== null && price(line.ownTotal)}</span>
              </div>
              {line.extraPrices.map((extra) => (
                <div className="oline oadd" key={extra.label}>
                  <figure>
                    {/* eslint-disable-next-line @next/next/no-img-element -- a small thumbnail */}
                    {extra.image && <img src={extra.image} alt="" />}
                    {extra.quantity > 1 && <b>{extra.quantity}</b>}
                  </figure>
                  <div>
                    {extra.label}
                    <small>{words.addOn}</small>
                  </div>
                  <span>{price(extra.total)}</span>
                </div>
              ))}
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

      {busy && step === last && (
        <div className="busy" role="status">
          <div className="spin" />
          <span className="vh">{words.placing}</span>
        </div>
      )}
    </div>
  );
}
