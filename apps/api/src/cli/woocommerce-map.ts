/**
 * Pure mapping of a WooCommerce product export (CSV) to catalog concepts. No database access, so
 * every rule here is unit tested. The export is untrusted input: HTML is reduced to plain text and
 * every record is validated again by the catalog services during import.
 */

export type Row = Record<string, string>;

export function parseCsv(input: string): Row[] {
  const text = input.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n') {
      row.push(field.replace(/\r$/, ''));
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field || row.length) rows.push([...row, field]);
  const header = rows.shift() ?? [];
  return rows.map((r) => Object.fromEntries(header.map((key, i) => [key, r[i] ?? ''])));
}

export type Kind = 'flower' | 'cake' | 'balloon' | 'card' | 'extra';

export function attributesOf(row: Row): { name: string; values: string[] }[] {
  return [1, 2, 3].flatMap((n) => {
    const name = row[`Attribute ${n} name`]?.trim();
    if (!name) return [];
    const values = (row[`Attribute ${n} value(s)`] ?? '')
      .split(/(?<!\\),/)
      .map((v) => v.replace(/\\,/g, ',').trim())
      .filter(Boolean);
    return [{ name, values }];
  });
}

export function kindOf(row: Row): Kind {
  const name = row['Name']?.toLowerCase() ?? '';
  if (/balloons/.test(name) && /colou?r|lavender/.test(name)) return 'balloon';
  if (/\bcard\b/.test(name)) return 'card';
  if (/topper|candle/.test(name)) return 'extra';
  const options = attributesOf(row)
    .map((a) => `${a.name} ${a.values.join(' ')}`)
    .join(' ')
    .toLowerCase();
  const categories = row['Categories'] ?? '';
  if (/cake|cupcake|tres leches/.test(name)) return 'cake';
  if (/flavor|filling|kg|portion|gram/.test(options)) return 'cake';
  // Cupcake boxes sold by the piece carry no floral category.
  if (/^\W*(summer berry|chocolate raspberry)$/.test(name) && !categories.includes('Floral')) {
    return 'cake';
  }
  return 'flower';
}

/** "21 pcs" or "1 Pc" gives a stem count; anything else is not one. */
export function stemCount(value: string): number | null {
  const match = /^(\d{1,4})\s*pcs?$/i.exec(value.trim());
  return match ? Number(match[1]) : null;
}

/** A decimal price string to integer minor units, without floating point. */
export function toMinorUnits(value: string): number | null {
  const match = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  nbsp: ' ',
  quot: '"',
  lt: '<',
  gt: '>',
  '#39': "'",
};

export function plainText(html: string): string {
  return html
    .replace(/\\n/g, '\n')
    .replace(/<(br|\/p|\/li|\/h\d|\/div)[^>]*>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<[^>]*>/g, '')
    .replace(/\[\/?[a-z_]+[^\]]*\]/gi, '')
    .replace(/&(amp|nbsp|quot|lt|gt|#39);/g, (_, e: string) => ENTITIES[e] ?? '')
    .replace(/[ \t]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export const cleanName = (name: string): string =>
  name
    .replace(/[\u2060\u200B]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

export const COLOURS = {
  red: { label: 'Red', hex: '#B3202C' },
  pink: { label: 'Pink', hex: '#E89AB0' },
  white: { label: 'White', hex: '#F7F5F0' },
  blue: { label: 'Blue', hex: '#4A6FB5' },
  purple: { label: 'Purple', hex: '#7E5AA8' },
  yellow: { label: 'Yellow', hex: '#E8C547' },
} as const;
export type Colour = keyof typeof COLOURS;

/** A suggestion from the name and colour categories only; the owner checks it. */
export function suggestColours(row: Row): Colour[] {
  const text = `${row['Name'] ?? ''} ${(row['Categories'] ?? '').match(/(Colors|Emotions) > \w+/g)?.join(' ') ?? ''}`;
  const words: [Colour, RegExp][] = [
    ['red', /\bred\b/i],
    ['pink', /\b(pink|ros[eé](?= (charm|reverie|water)))/i],
    ['white', /\b(white|snow)\b/i],
    ['blue', /\b(blue|azure)\b/i],
    ['purple', /\b(purple|lavender|violet)\b/i],
    ['yellow', /\b(yellow|golden|sunny)\b/i],
  ];
  return words.filter(([, pattern]) => pattern.test(text)).map(([colour]) => colour);
}

export interface CategoryPlan {
  /** Category paths, outermost first. */
  categories: string[][];
  collections: string[];
}

const KEPT_ROOTS: Record<string, string> = {
  Occasions: 'Occasions',
  'For Whom': 'For Whom',
  'Floral Selection': 'Flowers',
  Seasons: 'Seasons',
  Emotions: 'Emotions',
};

/**
 * Colour categories become the colour filter, promotions and series become collections, and the
 * "New Arrival" and "Variation" categories are dropped.
 */
export function planCategories(value: string): CategoryPlan {
  const categories = new Map<string, string[]>();
  const collections = new Set<string>();
  for (const entry of value.split(/(?<!\\),/)) {
    const [root = '', child] = entry.split('>').map((p) => p.trim());
    const kept = KEPT_ROOTS[root];
    if (kept) {
      if (child === 'Red') continue;
      const path = child ? [kept, child] : [kept];
      categories.set(path.join('>'), path);
    } else if (root === 'Promotion' && child) collections.add(child);
    else if (root === 'Signature' || root === 'Flork Series') collections.add(root);
  }
  return { categories: [...categories.values()], collections: [...collections] };
}

/** Picture addresses on the shop's own host only, always over HTTPS, in gallery order. */
export function imageUrls(value: string, host: string): string[] {
  const urls = value.split(',').flatMap((entry) => {
    const url = URL.canParse(entry.trim()) ? new URL(entry.trim()) : null;
    if (!url || url.hostname !== host || url.username || url.port) return [];
    url.protocol = 'https:';
    return [url.href];
  });
  return [...new Set(urls)];
}
