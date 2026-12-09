import { api, type Store } from './server';

/** Until when today's delivery can be ordered, from the delivery slots; null when closed. */
export async function sameDay(store: Store) {
  const found = await api<{ cutoffAt: string | null }>('/delivery/same-day', store.query);
  const cutoffAt = found?.cutoffAt ?? null;
  const time =
    cutoffAt &&
    new Intl.DateTimeFormat(store.language.code === 'ar' ? 'ar-AE' : 'en-US', {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: store.market.timezone,
    })
      .format(new Date(cutoffAt))
      .replace(':00', '');
  return { cutoffAt, time };
}
