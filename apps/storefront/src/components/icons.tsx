import type { ReactNode } from 'react';

/** The mockup's line icons. */
const svg = (children: ReactNode, size = 22, className?: string) => (
  <svg
    aria-hidden
    className={className}
    width={size}
    height={size}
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

export const MenuIcon = () => svg(<path d="M3.5 7h17M3.5 12h17M3.5 17h17" />);
export const CloseIcon = () => svg(<path d="m6 6 12 12M18 6 6 18" />, 20);
export const Chevron = ({ size = 10 }: { size?: number }) => (
  <svg aria-hidden width={size} height={size} viewBox="0 0 10 10">
    <path d="m2 3.5 3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.2" />
  </svg>
);
/** Point the way the language reads; mirrored in right-to-left. */
export const Arrow = () => svg(<path d="M4 12h15m-6-6 6 6-6 6" />, 18, 'flip');
export const BackArrow = () => svg(<path d="M20 12H5m6-6-6 6 6 6" />, 18, 'flip');
export const SearchIcon = ({ size = 22 }: { size?: number }) =>
  svg(
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.5 15.5 5 5" />
    </>,
    size,
  );
export const PinIcon = ({ size = 20 }: { size?: number }) =>
  svg(
    <>
      <path d="M12 21s-6.5-6.1-6.5-11a6.5 6.5 0 0 1 13 0c0 4.9-6.5 11-6.5 11Z" />
      <circle cx="12" cy="10" r="2.3" />
    </>,
    size,
  );
export const AccountIcon = () =>
  svg(
    <>
      <circle cx="12" cy="8.5" r="3.8" />
      <path d="M4.5 20.5c1.2-3.6 4.1-5.5 7.5-5.5s6.3 1.9 7.5 5.5" />
    </>,
  );
export const BagIcon = () =>
  svg(
    <>
      <path d="M5 8h14l-1 12.5H6L5 8Z" />
      <path d="M9 10V6.5a3 3 0 0 1 6 0V10" />
    </>,
  );
export const PlusIcon = () => svg(<path d="M12 5v14M5 12h14" />, 18);
export const PauseIcon = () => svg(<path d="M8 5v14M16 5v14" />, 16);
export const PlayIcon = () => svg(<path d="M7 5l12 7-12 7z" fill="currentColor" />, 16);
export const PROMISE = {
  flower: svg(
    <path d="M12 3c2 3 2 5 0 8-2-3-2-5 0-8ZM12 11v10M12 15c-3 0-5-2-6-4 3 0 5 1 6 4Zm0 2c3 0 5-2 6-4-3 0-5 1-6 4Z" />,
    26,
  ),
  van: svg(
    <>
      <path d="M3 7h11v9H3zM14 10h4l3 3v3h-7" />
      <circle cx="7" cy="17.5" r="1.7" fill="#fff" />
      <circle cx="17" cy="17.5" r="1.7" fill="#fff" />
    </>,
    26,
  ),
  card: svg(
    <>
      <rect x="4" y="6" width="16" height="12" />
      <path d="m4 7 8 6 8-6" />
    </>,
    26,
  ),
  lock: svg(
    <>
      <rect x="5" y="10" width="14" height="10" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </>,
    26,
  ),
};
