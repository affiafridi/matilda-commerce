import { fromLocalInput, fromMinor, toLocalInput, toMinor } from '@/lib/catalog';

/** What the extras library API returns for one group. */
export interface ApiExtrasGroup {
  id: string;
  key: string;
  required: boolean;
  minSelect: number;
  maxSelect: number | null;
  active: boolean;
  browsable: boolean;
  translations: Array<{ language: string; label: string }>;
  items: Array<{
    kind: 'INLINE' | 'PRODUCT';
    key: string | null;
    productId: string | null;
    variationId: string | null;
    mediaAssetId: string | null;
    maxQuantity: number;
    translations: Array<{ language: string; label: string }>;
    prices: Array<{ marketId: string; currency: string; delta: number }>;
  }>;
  assignments: ApiAssignment[];
}

export interface ApiAssignment {
  id: string;
  scope: Scope;
  targetId: string | null;
  targetName: string;
  effect: 'SHOW' | 'HIDE';
  sortOrder: number;
  startsAt: string | null;
  endsAt: string | null;
}

export interface ApiExtrasListRow {
  id: string;
  key: string;
  label: string;
  active: boolean;
  browsable: boolean;
  itemCount: number;
  photos: number;
  preview: Array<{ label: string; mediaAssetId: string | null }>;
  appliesTo: ApiAssignment[];
}

export type Scope = 'BRAND' | 'CATEGORY' | 'COLLECTION' | 'PRODUCT';

export interface ItemDraft {
  kind: 'INLINE' | 'PRODUCT';
  key: string;
  productId: string;
  variationId: string;
  mediaAssetId: string;
  maxQuantity: string;
  en: string;
  ar: string;
  /** `marketId|currency` to the amount as typed. */
  charges: Record<string, string>;
}

export interface AssignmentDraft {
  scope: Scope;
  targetId: string;
  targetName: string;
  effect: 'SHOW' | 'HIDE';
  startsAt: string;
  endsAt: string;
}

export interface GroupDraft {
  key: string;
  en: string;
  ar: string;
  active: boolean;
  browsable: boolean;
  required: boolean;
  minSelect: string;
  maxSelect: string;
  items: ItemDraft[];
  assignments: AssignmentDraft[];
}

const text = (rows: Array<{ language: string; label: string }>, lang: string) =>
  rows.find((r) => r.language === lang)?.label ?? '';

export const emptyGroup = (): GroupDraft => ({
  key: '',
  en: '',
  ar: '',
  active: true,
  browsable: false,
  required: false,
  minSelect: '0',
  maxSelect: '',
  items: [],
  // Most sets (balloons, cards) belong on every product; staff narrow it down if not.
  assignments: [
    { scope: 'BRAND', targetId: '', targetName: '', effect: 'SHOW', startsAt: '', endsAt: '' },
  ],
});

export const emptyItem = (kind: ItemDraft['kind'] = 'INLINE'): ItemDraft => ({
  kind,
  key: '',
  productId: '',
  variationId: '',
  mediaAssetId: '',
  maxQuantity: '1',
  en: '',
  ar: '',
  charges: {},
});

export const toDraft = (g: ApiExtrasGroup): GroupDraft => ({
  key: g.key,
  en: text(g.translations, 'en'),
  ar: text(g.translations, 'ar'),
  active: g.active,
  browsable: g.browsable,
  required: g.required,
  minSelect: String(g.minSelect),
  maxSelect: g.maxSelect?.toString() ?? '',
  items: g.items.map((i) => ({
    kind: i.kind,
    key: i.key ?? '',
    productId: i.productId ?? '',
    variationId: i.variationId ?? '',
    mediaAssetId: i.mediaAssetId ?? '',
    maxQuantity: String(i.maxQuantity),
    en: text(i.translations, 'en'),
    ar: text(i.translations, 'ar'),
    charges: Object.fromEntries(
      i.prices.map((p) => [`${p.marketId}|${p.currency}`, fromMinor(p.delta, p.currency)]),
    ),
  })),
  assignments: g.assignments.map((a) => ({
    scope: a.scope,
    targetId: a.targetId ?? '',
    targetName: a.targetName,
    effect: a.effect,
    startsAt: toLocalInput(a.startsAt),
    endsAt: toLocalInput(a.endsAt),
  })),
});

/** "Birthday balloons" to "birthday-balloons": the key the API needs. */
export const slugOf = (name: string) =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

/** A key not yet taken in this list, built from the name. */
export function freshKey(name: string, taken: Set<string>, fallback: string) {
  const base = slugOf(name) || fallback;
  let key = base;
  for (let n = 2; taken.has(key); n += 1) key = `${base}-${n}`.slice(0, 60);
  taken.add(key);
  return key;
}

const whole = (value: string, what: string) => {
  if (value.trim() === '') return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) throw new Error(`${what} must be a whole number.`);
  return n;
};

/** The request bodies for a draft, or an Error whose message tells the person what to fix. */
export function toBodies(draft: GroupDraft, sortOrder = 0) {
  const name = draft.en.trim();
  if (!name) throw new Error('Give the set a name in English.');
  const taken = new Set(draft.items.flatMap((i) => (i.key ? [i.key] : [])));
  const group = {
    key: draft.key || slugOf(name) || 'extras',
    required: draft.required,
    minSelect: whole(draft.minSelect, 'The fewest choices') ?? 0,
    maxSelect: whole(draft.maxSelect, 'The most choices'),
    sortOrder,
    active: draft.active,
    browsable: draft.browsable,
    translations: [
      { language: 'en', label: name },
      ...(draft.ar.trim() ? [{ language: 'ar', label: draft.ar.trim() }] : []),
    ],
    items: draft.items.map((it, n) => {
      const where = `Choice ${n + 1}`;
      if (!it.en.trim()) throw new Error(`${where} needs a name in English.`);
      const maxQuantity = whole(it.maxQuantity, `${where}: the most per order`) ?? 1;
      if (maxQuantity < 1) throw new Error(`${where}: the most per order must be at least 1.`);
      const translations = [
        { language: 'en', label: it.en.trim() },
        ...(it.ar.trim() ? [{ language: 'ar', label: it.ar.trim() }] : []),
      ];
      if (it.kind === 'PRODUCT') {
        if (!it.productId) throw new Error(`${where}: choose the product.`);
        return {
          kind: 'PRODUCT' as const,
          productId: it.productId,
          ...(it.variationId && { variationId: it.variationId }),
          maxQuantity,
          sortOrder: n,
          mediaAssetId: null,
          translations,
        };
      }
      const prices = Object.entries(it.charges)
        .filter(([, v]) => v.trim() !== '')
        .map(([k, v]) => {
          const [marketId = '', currency = ''] = k.split('|');
          const delta = toMinor(v, currency);
          if (delta === null) throw new Error(`${where}: enter a valid price.`);
          return { marketId, currency, delta };
        });
      if (prices.length === 0) throw new Error(`${where}: add a price for at least one market.`);
      return {
        kind: 'INLINE' as const,
        key: it.key || freshKey(it.en, taken, `choice-${n + 1}`),
        maxQuantity,
        sortOrder: n,
        mediaAssetId: it.mediaAssetId || null,
        translations,
        prices,
      };
    }),
  };
  if (group.items.length === 0) throw new Error('Add at least one choice.');
  const assignments = draft.assignments.map((a, n) => {
    if (a.scope !== 'BRAND' && !a.targetId) {
      throw new Error(`Place ${n + 1}: choose the ${a.scope.toLowerCase()}.`);
    }
    return {
      scope: a.scope,
      ...(a.scope !== 'BRAND' && { targetId: a.targetId }),
      effect: a.effect,
      sortOrder: n,
      startsAt: fromLocalInput(a.startsAt),
      endsAt: fromLocalInput(a.endsAt),
    };
  });
  return { group, assignments };
}

const SCOPE_WORD: Record<Scope, string> = {
  BRAND: 'Everything',
  CATEGORY: 'Category',
  COLLECTION: 'Collection',
  PRODUCT: 'Product',
};
export const scopeWord = (scope: Scope) => SCOPE_WORD[scope];

/** "Everything", "Category: Eid gifts", "Not on: Small posy": one place, in words. */
export function placeText(a: Pick<ApiAssignment, 'scope' | 'effect' | 'targetName'>): string {
  const where = a.scope === 'BRAND' ? 'Everything' : `${SCOPE_WORD[a.scope]}: ${a.targetName}`;
  return a.effect === 'HIDE' ? `Not on ${where.charAt(0).toLowerCase()}${where.slice(1)}` : where;
}

/** "Everything", "Category: Eid gifts": where a rule points, without show or hide. */
export function whereText(a: Pick<ApiAssignment, 'scope' | 'targetName'>): string {
  return a.scope === 'BRAND' ? 'Everything' : `${SCOPE_WORD[a.scope]}: ${a.targetName}`;
}

/** "1 Mar", or "1 Mar 2027" when it is not this year. */
const shortDate = (local: string) => {
  const d = new Date(local);
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }),
  });
};

/** "until 5 Jan", "from 1 Mar" or "1 Mar to 5 Jan"; empty when there are no dates. */
export function windowText(from: string | null, until: string | null): string {
  const a = from ? shortDate(from) : '';
  const b = until ? shortDate(until) : '';
  if (a && b) return `${a} to ${b}`;
  if (a) return `from ${a}`;
  if (b) return `until ${b}`;
  return '';
}

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const listOf = (parts: string[]) =>
  parts.length < 2 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;

/** The outcome in one sentence, so nobody has to read the rules to know what customers see. */
export function reachSentence(d: GroupDraft): string {
  const show = d.assignments.filter((a) => a.effect === 'SHOW');
  const hide = d.assignments.filter((a) => a.effect === 'HIDE');
  const off = d.active ? '' : 'Switched off, so customers see nothing. ';
  if (show.length === 0) {
    return d.browsable
      ? `${off}Not placed anywhere. Customers find it under “More extras” on any product.`
      : `${off}Not shown anywhere yet. Choose the places below.`;
  }
  const where = listOf(
    show.map((a) =>
      a.scope === 'BRAND'
        ? 'every product'
        : `${lower(SCOPE_WORD[a.scope])} ${a.targetName || '(not chosen)'}`,
    ),
  );
  const except = hide.length
    ? `, except ${listOf(hide.map((a) => `${lower(SCOPE_WORD[a.scope])} ${a.targetName || '(not chosen)'}`))}`
    : '';
  const dates = windowText(show[0]?.startsAt || null, show[0]?.endsAt || null);
  return `${off}Customers see this on ${where}${except}${dates ? `, ${dates}` : ''}.${
    d.browsable ? ' It is also listed under “More extras” on other products.' : ''
  }`;
}
