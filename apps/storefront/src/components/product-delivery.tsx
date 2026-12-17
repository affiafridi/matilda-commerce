'use client';

import { useEffect, useState } from 'react';
import { addDays, dayText, slotText, todayIn } from '@/lib/dates';
import { csrfToken } from '@/lib/csrf';
import { savedWhen, WHEN_KEY } from '@/lib/when';
import type { CheckoutWords } from '@/lib/words';
import { type Days, DeliveryPicker, type Slot, type When } from './delivery-picker';

type Dates = Array<{ date: string; slots: Slot[] }>;

/** Delivery day and time on the product page, for the chosen size, in the city picked in the header. */
export function ProductDelivery({
  shop,
  timeZone,
  cities,
  line,
  words,
}: {
  shop: { market: string; language: string };
  timeZone: string;
  cities: Array<{ id: string; code: string }>;
  line: { productId: string; variationId?: string; quantity: number };
  words: CheckoutWords;
}) {
  const [days, setDays] = useState<Days | null>(null);
  const [when, setWhen] = useState<When | null>(null);
  const [city, setCity] = useState<{ id: string; code: string } | null>(null);
  const today = todayIn(timeZone);
  const { productId, variationId, quantity } = line;

  // The header's city, read after load so the server and browser agree on the first paint.
  useEffect(() => {
    const code = localStorage.getItem('mf-city');
    queueMicrotask(() => setCity(cities.find((c) => c.code === code) ?? cities[0] ?? null));
  }, [cities]);

  useEffect(() => {
    if (!city) return;
    let current = true;
    const ask = (from: string) =>
      fetch(`/api/v1/checkout/availability?${new URLSearchParams({ market: shop.market })}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(csrfToken() && { 'X-CSRF-Token': csrfToken() }),
        },
        body: JSON.stringify({
          areaId: city.id,
          lines: [{ productId, variationId, quantity }],
          from,
          days: 31,
        }),
      }).then((r) => (r.ok ? (r.json() as Promise<{ dates: Dates }>) : null));
    void Promise.all([ask(today), ask(addDays(today, 31))]).then((pages) => {
      if (!current) return;
      const dates = pages.flatMap((p) => p?.dates ?? []);
      const first = dates[0];
      if (!first?.slots[0]) {
        setDays(null);
        setWhen(null);
        return;
      }
      const found: Days = new Map(dates.map((d) => [d.date, d.slots]));
      const saved = savedWhen();
      setDays(found);
      setWhen((old) => {
        const keep =
          (old && found.get(old.date)?.some((s) => s.slotId === old.slotId) && old) ||
          (saved?.city === city.code &&
            found.get(saved.date)?.some((s) => s.slotId === saved.slotId) && {
              date: saved.date,
              slotId: saved.slotId,
            });
        return keep || { date: first.date, slotId: first.slots[0]!.slotId };
      });
    });
    return () => {
      current = false;
    };
  }, [city, productId, variationId, quantity, shop.market, today]);

  // Remembered, so checkout opens on the same day and time.
  useEffect(() => {
    if (when && city) localStorage.setItem(WHEN_KEY, JSON.stringify({ city: city.code, ...when }));
  }, [when, city]);

  if (!days || !when) return null;
  const slot = days.get(when.date)?.find((s) => s.slotId === when.slotId);
  return (
    <div className="grp">
      <div className="lab">
        <b>{words.when}</b>
        <span aria-live="polite">
          {slot &&
            `${dayText(shop.language, words, today, when.date)}, ${slotText(shop.language, slot)}`}
        </span>
      </div>
      <DeliveryPicker
        language={shop.language}
        words={words}
        today={today}
        days={days}
        value={when}
        onChange={setWhen}
      />
    </div>
  );
}
