import type { Cart } from './cart-view';
import { csrfToken } from './csrf';

/** What the browser sends to the cart. Prices are never part of it. */
export interface CartAdd {
  productId: string;
  variationId?: string;
  quantity: number;
  note?: string;
  addOns: Array<{ addOnId: string; quantity: number }>;
}

const COUNT = 'mf-cart-count';
const CHANGED = 'mf-cart';
const TOAST = 'mf-toast';

export const cartCount = () => Number(localStorage.getItem(COUNT)) || 0;

export function onCart(changed: () => void) {
  window.addEventListener(CHANGED, changed);
  window.addEventListener('storage', changed);
  return () => {
    window.removeEventListener(CHANGED, changed);
    window.removeEventListener('storage', changed);
  };
}

export interface ToastMessage {
  text: string;
  action?: { label: string; run: () => void };
}
export const toast = (text: string, action?: ToastMessage['action']) =>
  window.dispatchEvent(new CustomEvent(TOAST, { detail: { text, action } }));
export function onToast(show: (message: ToastMessage) => void) {
  const listen = (e: Event) => show((e as CustomEvent<ToastMessage>).detail);
  window.addEventListener(TOAST, listen);
  return () => window.removeEventListener(TOAST, listen);
}

let current: Cart | null = null;
/** The cart as last read; null until it has been read or when there is none. */
export const theCart = () => current;

function remember(cart: Cart | null) {
  current = cart;
  localStorage.setItem(COUNT, String(cart?.count ?? 0));
  window.dispatchEvent(new Event(CHANGED));
}

type Shop = { market: string; language: string };

/** One cart call. The API decides everything; this only shows what it answered. */
export async function callCart(
  shop: Shop,
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  path = '',
  body?: object,
): Promise<{ ok: boolean; message?: string }> {
  try {
    const query = new URLSearchParams({ market: shop.market, lang: shop.language });
    const res = await fetch(`/api/v1/cart${path}?${query}`, {
      method,
      // A signed-in customer's changes carry their CSRF token; a guest has none.
      headers: {
        ...(body && { 'Content-Type': 'application/json' }),
        ...(csrfToken() && { 'X-CSRF-Token': csrfToken() }),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = (await res.json()) as { cart?: Cart | null; message?: string };
    if (!res.ok) return { ok: false, message: data.message };
    remember(data.cart ?? null);
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

export const addToCart = async (shop: Shop, line: CartAdd): Promise<boolean> =>
  (await callCart(shop, 'POST', '/lines', line)).ok;

const OPEN = 'mf-cart-open';
export const openCart = () => window.dispatchEvent(new Event(OPEN));
/** After an add: opens the cart once the flying photo has landed (at once without motion). */
export const openCartSoon = () =>
  void window.setTimeout(
    openCart,
    matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 750,
  );
export function onOpenCart(open: () => void) {
  window.addEventListener(OPEN, open);
  return () => window.removeEventListener(OPEN, open);
}

/** The product photo lifts, curves over to the cart and shrinks into it. */
export function flyToCart(photo: HTMLImageElement | null) {
  const target = document.querySelector('[data-cart]');
  if (!photo || !target || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const from = photo.getBoundingClientRect();
  const to = target.getBoundingClientRect();
  const size = Math.min(from.width, from.height, 220);
  const x0 = from.left + (from.width - size) / 2;
  const y0 = from.top + (from.height - size) / 2;
  const dx = to.left + to.width / 2 - x0 - size / 2;
  const dy = to.top + to.height / 2 - y0 - size / 2;
  const dot = document.createElement('div');
  dot.className = 'fly';
  dot.style.cssText = `position:fixed;z-index:60;pointer-events:none;overflow:hidden;left:${x0}px;top:${y0}px;width:${size}px;height:${size}px;box-shadow:0 14px 34px -12px rgba(0,0,0,.5)`;
  const copy = new Image();
  copy.alt = '';
  copy.src = photo.currentSrc || photo.src;
  copy.style.cssText = 'width:100%;height:100%;object-fit:cover';
  dot.append(copy);
  document.body.append(dot);
  const cx = dx * 0.35;
  const cy = Math.min(0, dy) - 120;
  const frames = Array.from({ length: 25 }, (_, i) => {
    const t = i / 24;
    const x = 2 * (1 - t) * t * cx + t * t * dx;
    const y = 2 * (1 - t) * t * cy + t * t * dy;
    return {
      transform: `translate(${x}px,${y}px) scale(${1 - 0.88 * t})`,
      borderRadius: `${Math.min(50, t * 90)}%`,
      opacity: t > 0.9 ? 0.4 : 1,
    };
  });
  const easing = 'cubic-bezier(.45,.05,.35,1)';
  dot.animate(frames, { duration: 850, easing, fill: 'forwards' }).onfinish = () => dot.remove();
}
