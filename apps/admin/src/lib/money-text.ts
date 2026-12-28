/** Amounts in integer minor units to and from the text staff read and type. No floating point. */

const MINOR_DIGITS: Record<string, number> = {
  KWD: 3,
  BHD: 3,
  OMR: 3,
  JOD: 3,
  TND: 3,
  JPY: 0,
  KRW: 0,
};
export const minorDigits = (currency: string) => MINOR_DIGITS[currency] ?? 2;

/** "12.50" in major units to integer minor units (1250); null when it is not a valid amount. */
export function toMinor(text: string, currency: string): number | null {
  const digits = minorDigits(currency);
  const clean = text.trim();
  const re = new RegExp(`^\\d{1,9}(\\.\\d{1,${Math.max(digits, 1)}})?$`);
  if (!re.test(clean)) return null;
  if (digits === 0 && clean.includes('.')) return null;
  const [whole = '0', fraction = ''] = clean.split('.');
  return Number(whole) * 10 ** digits + Number(fraction.padEnd(digits, '0').slice(0, digits) || 0);
}

export function fromMinor(amount: number, currency: string): string {
  const digits = minorDigits(currency);
  if (digits === 0) return String(amount);
  // The sign is kept apart, so -50 fils reads -0.50 and not -.50.
  const sign = amount < 0 ? '-' : '';
  const text = String(Math.abs(amount)).padStart(digits + 1, '0');
  return `${sign}${text.slice(0, -digits)}.${text.slice(-digits)}`;
}
