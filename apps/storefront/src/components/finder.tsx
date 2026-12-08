'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Arrow, Chevron } from './icons';

export type FinderWords = Record<
  | 'headline'
  | 'intro'
  | 'deliverTo'
  | 'chooseArea'
  | 'deliveryDay'
  | 'today'
  | 'orderBy'
  | 'tomorrow'
  | 'anotherDay'
  | 'pickDate'
  | 'deliveryDate'
  | 'show'
  | 'open',
  string
>;

/** Where and when. The choice travels to the product list in the address. */
export function Finder({
  words,
  areas,
  tomorrow,
  action,
  locale,
}: {
  words: FinderWords;
  areas: Array<{ code: string; name: string }>;
  /** ISO date and its short label, worked out in the market's time zone. */
  tomorrow: { date: string; label: string };
  action: string;
  locale: string;
}) {
  const router = useRouter();
  const [day, setDay] = useState<'today' | 'tomorrow' | 'pick'>('today');
  const [date, setDate] = useState('');
  const [area, setArea] = useState('');
  const picked = date
    ? new Intl.DateTimeFormat(locale, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC',
      }).format(new Date(date))
    : words.pickDate;
  const choices = [
    ['today', words.today, words.orderBy],
    ['tomorrow', words.tomorrow, tomorrow.label],
    ['pick', words.anotherDay, picked],
  ] as const;

  return (
    <section className="finder" aria-labelledby="finder-heading">
      <div className="fhead">
        <h1 id="finder-heading">{words.headline}</h1>
        <p className="muted">{words.intro}</p>
      </div>
      <form
        className="ffields"
        onSubmit={(e) => {
          e.preventDefault();
          const when = day === 'tomorrow' ? tomorrow.date : day === 'pick' && date ? date : 'today';
          const query = new URLSearchParams({ ...(area && { area }), date: when });
          router.push(`${action}?${query}`);
        }}
      >
        <div className="fl">
          <label htmlFor="finder-area">{words.deliverTo}</label>
          <div className="selectwrap">
            <select id="finder-area" value={area} onChange={(e) => setArea(e.target.value)}>
              <option value="">{words.chooseArea}</option>
              {areas.map((a) => (
                <option key={a.code} value={a.code}>
                  {a.name}
                </option>
              ))}
            </select>
            <Chevron />
          </div>
        </div>
        <fieldset className="fl">
          <legend>{words.deliveryDay}</legend>
          <div className="days">
            {choices.map(([value, label, note]) => (
              <label key={value}>
                <input
                  type="radio"
                  name="day"
                  value={value}
                  checked={day === value}
                  onChange={() => setDay(value)}
                />
                {label}
                <small>{note}</small>
              </label>
            ))}
          </div>
        </fieldset>
        <button className="btn">
          {words.show} <Arrow />
        </button>
        {day === 'pick' && (
          <div className="pickdate">
            <label className="vh" htmlFor="finder-date">
              {words.deliveryDate}
            </label>
            <input
              id="finder-date"
              type="date"
              min={tomorrow.date}
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
        )}
        <p className="fnote">
          <i aria-hidden />
          {words.open}
        </p>
      </form>
    </section>
  );
}
