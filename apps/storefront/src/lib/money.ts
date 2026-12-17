/** "AED 1,600" or "AED 12.50", from minor units. For display; the API decides what is charged. */
export function money(like: { currency: string; display: string }, minor: number): string {
  const digits = like.display.split('.')[1]?.length ?? 0;
  const value = (minor / 10 ** digits).toLocaleString('en-US', {
    minimumFractionDigits: minor % 10 ** digits ? digits : 0,
    maximumFractionDigits: digits,
  });
  return `${like.currency} ${value}`;
}
