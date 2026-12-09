'use client';

import { useRef, useState } from 'react';
import type { CheckoutWords } from '@/lib/words';

export interface Slot {
  slotId: string;
  start: string;
  end: string;
  feeMinor: number;
  freeOverMinor: number | null;
}
/** The days the shop can deliver this cart, each with its free times. */
export type Days = Map<string, Slot[]>;
export interface When {
  date: string;
  slotId: string;
}

const at = (date: string) => new Date(`${date}T12:00:00Z`);
export const addDays = (date: string, n: number) =>
  new Date(at(date).getTime() + n * 864e5).toISOString().slice(0, 10);
export const todayIn = (timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());

const format = (language: string, date: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(language === 'ar' ? 'ar-AE-u-nu-latn-ca-gregory' : 'en-GB', {
    ...options,
    timeZone: 'UTC',
  }).format(at(date));

/** "9 AM – 11 AM" */
export function slotText(language: string, slot: Pick<Slot, 'start' | 'end'>) {
  const clock = (time: string) =>
    new Intl.DateTimeFormat(language === 'ar' ? 'ar-AE-u-nu-latn' : 'en-US', {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: 'UTC',
    })
      .format(new Date(`1970-01-01T${time.slice(0, 5)}:00Z`))
      .replace(':00', '');
  return `${clock(slot.start)} – ${clock(slot.end)}`;
}

export function dayText(language: string, words: CheckoutWords, today: string, date: string) {
  if (date === today) return words.today;
  if (date === addDays(today, 1)) return words.tomorrow;
  return format(language, date, { weekday: 'short', day: 'numeric', month: 'short' });
}

const Side = ({ next }: { next?: boolean }) => (
  <svg className="flip" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
    <path
      d={next ? 'm9 5 7 7-7 7' : 'm15 5-7 7 7 7'}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    />
  </svg>
);

/** Today, Tomorrow, and one popup for any date: the day first, then the time. */
export function DeliveryPicker({
  language,
  words,
  today,
  days,
  value,
  onChange,
}: {
  language: string;
  words: CheckoutWords;
  today: string;
  days: Days;
  value: When;
  onChange: (value: When) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  /** The day whose times are shown; null shows the month. */
  const [day, setDay] = useState<string | null>(null);
  const [month, setMonth] = useState(value.date.slice(0, 7));
  const tomorrow = addDays(today, 1);
  const later = value.date > tomorrow;
  const chosen = days.get(value.date)?.find((s) => s.slotId === value.slotId);
  const lastMonth = ([...days.keys()].at(-1) ?? today).slice(0, 7);

  const open = (date: string | null) => {
    setDay(date);
    setMonth((date ?? value.date).slice(0, 7));
    dialog.current?.showModal();
  };
  const quick = (date: string) => {
    const first = days.get(date)?.[0];
    if (!first) return;
    if (value.date !== date) onChange({ date, slotId: first.slotId });
    open(date);
  };
  const move = (n: number) => {
    const d = at(`${month}-01`);
    d.setUTCMonth(d.getUTCMonth() + n);
    setMonth(d.toISOString().slice(0, 7));
  };
  const start = `${month}-01`;
  const count = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate();
  const close = (
    <button type="button" aria-label={words.close} onClick={() => dialog.current?.close()}>
      ✕
    </button>
  );

  return (
    <div className="dpick">
      <div className="dchips" role="group" aria-label={words.day}>
        {[today, tomorrow].map((date) => (
          <button
            key={date}
            type="button"
            aria-pressed={value.date === date}
            disabled={!days.has(date)}
            onClick={() => quick(date)}
          >
            <b>{date === today ? words.today : words.tomorrow}</b>
            <small>
              {value.date === date && chosen
                ? slotText(language, chosen)
                : format(language, date, { day: 'numeric', month: 'short' })}
            </small>
          </button>
        ))}
        <button
          type="button"
          aria-pressed={later}
          aria-haspopup="dialog"
          onClick={() => open(null)}
        >
          <b>{later ? dayText(language, words, today, value.date) : words.pick}</b>
          <small>{later && chosen ? slotText(language, chosen) : words.upTo}</small>
        </button>
      </div>
      <dialog
        ref={dialog}
        className="cal"
        aria-label={day ? words.chooseTime : words.chooseDate}
        onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
      >
        {day ? (
          <>
            <div className="ctitle">
              <button type="button" aria-label={words.backDate} onClick={() => setDay(null)}>
                <Side />
              </button>
              <b>{dayText(language, words, today, day)}</b>
              {close}
            </div>
            <div className="tgrid">
              {days.get(day)?.map((s) => (
                <button
                  key={s.slotId}
                  type="button"
                  aria-pressed={day === value.date && s.slotId === value.slotId}
                  onClick={() => {
                    onChange({ date: day, slotId: s.slotId });
                    dialog.current?.close();
                  }}
                >
                  {slotText(language, s)}
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <div className="ctitle">
              <b>{words.chooseDate}</b>
              {close}
            </div>
            <div className="chead">
              <button
                type="button"
                aria-label={words.prevMonth}
                disabled={month <= today.slice(0, 7)}
                onClick={() => move(-1)}
              >
                <Side />
              </button>
              <b aria-live="polite">
                {format(language, start, { month: 'long', year: 'numeric' })}
              </b>
              <button
                type="button"
                aria-label={words.nextMonth}
                disabled={month >= lastMonth}
                onClick={() => move(1)}
              >
                <Side next />
              </button>
            </div>
            <div className="cgrid">
              {Array.from({ length: 7 }, (_, i) => (
                <span key={`h${i}`}>
                  {format(language, addDays('2023-01-01', i), { weekday: 'narrow' })}
                </span>
              ))}
              {Array.from({ length: at(start).getUTCDay() }, (_, i) => (
                <span key={`e${i}`} />
              ))}
              {Array.from({ length: count }, (_, i) => {
                const date = addDays(start, i);
                return (
                  <button
                    key={date}
                    type="button"
                    disabled={!days.has(date)}
                    aria-pressed={date === value.date}
                    aria-label={format(language, date, { day: 'numeric', month: 'long' })}
                    onClick={() => setDay(date)}
                  >
                    {i + 1}
                  </button>
                );
              })}
            </div>
          </>
        )}
      </dialog>
    </div>
  );
}
