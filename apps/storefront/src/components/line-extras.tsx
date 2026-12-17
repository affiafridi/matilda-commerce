import type { ReactNode } from 'react';
import type { CartLine } from '@/lib/cart-view';

const icon = (children: ReactNode) => (
  <svg
    aria-hidden
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.4"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    {children}
  </svg>
);

/** A small picture for an extra, by the group it came from (extras have no photographs yet). */
const ICONS: Record<string, ReactNode> = {
  balloons: icon(
    <>
      <path d="M12 3c3.3 0 5.5 2.6 5.5 5.8 0 3.4-2.6 6-5.5 6s-5.5-2.6-5.5-6C6.5 5.6 8.700 3 12 3Z" />
      <path d="m12 14.800-.8 1.700h1.600zM12 16.500c-1 1.500 1 2.500 0 4.500" />
    </>,
  ),
  cards: icon(
    <>
      <rect x="4" y="6" width="16" height="12" />
      <path d="m4 7 8 6 8-6" />
    </>,
  ),
};
const GIFT = icon(
  <>
    <rect x="4" y="9" width="16" height="11" />
    <path d="M3 9h18M12 9v11M12 9c-2-3-5-3.500-5-1.500S10 9 12 9Zm0 0c2-3 5-3.500 5-1.500S14 9 12 9Z" />
  </>,
);

/**
 * The extras chosen with a bouquet, each as a small row with a picture tile, its name and its
 * price, so the customer sees what they added in the pop-up and what it costs.
 */
export function LineExtras({
  line,
  price,
  label,
}: {
  line: CartLine;
  price: (minor: number) => string;
  label: string;
}) {
  if (!line.extraPrices.length) return null;
  return (
    <ul className="xtras" aria-label={label}>
      {line.extraPrices.map((extra) => (
        <li key={extra.label}>
          <i className="xi">
            {extra.image ? (
              // eslint-disable-next-line @next/next/no-img-element -- a small thumbnail
              <img src={extra.image} alt="" />
            ) : (
              (ICONS[extra.group] ?? GIFT)
            )}
          </i>
          <span>
            {extra.label}
            {extra.quantity > 1 && ` × ${extra.quantity}`}
          </span>
          <b>{price(extra.total)}</b>
        </li>
      ))}
    </ul>
  );
}
