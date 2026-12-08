import type { ReactNode } from 'react';

const base = { 'aria-hidden': true, fill: 'none', stroke: 'currentColor' } as const;

export const MenuIcon = () => (
  <svg {...base} width="22" height="22" viewBox="0 0 24 24">
    <path d="M3.5 7h17M3.5 12h17M3.5 17h17" strokeWidth="1.4" strokeLinecap="round" />
  </svg>
);
export const CloseIcon = () => (
  <svg {...base} width="20" height="20" viewBox="0 0 24 24">
    <path d="m6 6 12 12M18 6 6 18" strokeWidth="1.4" strokeLinecap="round" />
  </svg>
);
export const Chevron = () => (
  <svg {...base} width="10" height="10" viewBox="0 0 10 10">
    <path d="m2 3.5 3 3 3-3" strokeWidth="1.2" />
  </svg>
);
/** Points the way the language reads; mirrored in right-to-left. */
export const Arrow = () => (
  <svg {...base} className="flip" width="18" height="18" viewBox="0 0 24 24">
    <path d="M4 12h15m-6-6 6 6-6 6" strokeWidth="1.4" strokeLinecap="round" />
  </svg>
);

const line = { strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
const icon = (path: ReactNode, size = 22) => (
  <svg {...base} {...line} width={size} height={size} viewBox="0 0 24 24">
    {path}
  </svg>
);
export const SearchIcon = () =>
  icon(
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.5 15.5 5 5" />
    </>,
  );
export const AccountIcon = () =>
  icon(
    <>
      <circle cx="12" cy="8.5" r="3.8" />
      <path d="M4.5 20.5c1.2-3.6 4.1-5.5 7.5-5.5s6.3 1.9 7.5 5.5" />
    </>,
  );
export const BagIcon = () =>
  icon(
    <>
      <path d="M5 8h14l-1 12.5H6L5 8Z" />
      <path d="M9 10V6.5a3 3 0 0 1 6 0V10" />
    </>,
  );
export const SOCIAL = {
  instagram: icon(
    <>
      <rect x="3.5" y="3.5" width="17" height="17" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.2" cy="6.8" r="1" />
    </>,
    18,
  ),
  facebook: icon(
    <path d="M14 8.5V7c0-.8.5-1.3 1.3-1.3H17V2.8h-2.6C11.9 2.8 11 4.5 11 6.6v1.9H8.5v3H11v9.7h3v-9.7h2.6l.4-3H14Z" />,
    18,
  ),
  tiktok: icon(<path d="M14 3v11.5a3.5 3.5 0 1 1-3-3.46M14 3c.4 2.6 2.2 4.4 5 4.6" />, 18),
  whatsapp: icon(
    <>
      <path d="M4 20l1.3-4A8 8 0 1 1 8 18.7L4 20Z" />
      <path d="M9 9.5c.3 2.2 2.3 4.2 4.5 4.6l1.2-1.2 1.6.8" />
    </>,
    18,
  ),
};
