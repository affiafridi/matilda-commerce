export type PageKind = 'home' | 'product' | 'listing' | 'account' | 'form' | 'page';

/**
 * Which page an address inside the shop leads to, from its shape alone, so its skeleton can show
 * before it arrives. Null for pages with a loading screen of their own.
 */
export function pageKind(path: string, categories: ReadonlySet<string>): PageKind | null {
  const parts = path.split('/').filter(Boolean);
  if (parts[0] === 'ar' || parts[0] === 'en') parts.shift();
  const [first, second] = parts;
  if (!first) return 'home';
  if (first === 'product' && second) return 'product';
  if (first === 'collections' && second) return 'listing';
  if (first === 'track') return 'form';
  if (first === 'account') {
    return !second || ['orders', 'details', 'addresses'].includes(second) ? 'account' : 'form';
  }
  if (['search', 'cart', 'checkout'].includes(first)) return null;
  if (parts.length === 1 && categories.has(decodeURIComponent(first))) return 'listing';
  return 'page';
}
