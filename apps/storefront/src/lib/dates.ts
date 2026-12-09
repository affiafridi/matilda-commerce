import type { CheckoutWords } from './words';

/** Dates as the shop shows them: calendar days (YYYY-MM-DD) and delivery times, in either language. */
export const at = (date: string) => new Date(`${date}T12:00:00Z`);
export const addDays = (date: string, n: number) =>
  new Date(at(date).getTime() + n * 864e5).toISOString().slice(0, 10);
export const todayIn = (timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());

export const format = (language: string, date: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(language === 'ar' ? 'ar-AE-u-nu-latn-ca-gregory' : 'en-GB', {
    ...options,
    timeZone: 'UTC',
  }).format(at(date));

/** "9 AM – 11 AM" */
export function slotText(language: string, slot: { start: string; end: string }) {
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
