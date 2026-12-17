import type { CartLine } from '@/lib/cart-view';

/** "15 stems · Gold balloons". */
export const lineDetail = (line: CartLine, stems: string) => [
  ...line.variation.map((v) =>
    v.attribute === 'stems' ? `${v.valueLabel} ${stems}` : v.valueLabel,
  ),
  ...line.extras,
];
