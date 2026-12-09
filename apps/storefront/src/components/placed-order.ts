/** The order just placed, as the shopper saw it. It stays in this browser tab only. */
export interface PlacedOrder {
  number: string;
  name: string;
  address: string;
  when: string;
  message: string;
  total: string;
  /** What the shopper typed as their own details, to offer them an account. */
  contact: { name: string; email: string; phone: string };
  lines: Array<{
    id: string;
    name: string;
    image: string | null;
    quantity: number;
    detail: string;
    total: string;
  }>;
}

const KEY = 'mf-order';

export const rememberOrder = (order: PlacedOrder) =>
  sessionStorage.setItem(KEY, JSON.stringify(order));

let read: { text: string; order: PlacedOrder } | null = null;
/** The same object for the same stored text, so a component can watch it. */
export function placedOrder(): PlacedOrder | null {
  const text = sessionStorage.getItem(KEY);
  if (!text) return null;
  if (read?.text !== text) read = { text, order: JSON.parse(text) as PlacedOrder };
  return read.order;
}
