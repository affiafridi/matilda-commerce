import { type CheckedPage, pageIssues } from './seo-checks';
import { mergeSettings, shorten, titleFor } from './seo-text';

const page = (id: string, over: Partial<CheckedPage> = {}): CheckedPage => ({
  type: 'PRODUCT',
  id,
  name: id,
  translated: true,
  indexed: true,
  title: `Title ${id}`,
  description: `About ${id}`,
  written: true,
  ...over,
});
const codes = (pages: CheckedPage[]) => pageIssues(pages).map((i) => `${i.code}:${i.id}`);

describe('SEO content checks', () => {
  it('reports lengths, missing descriptions and missing translations', () => {
    expect(
      codes([
        page('a', { title: 'x'.repeat(61) }),
        page('b', { description: null }),
        page('c', { description: 'y'.repeat(161) }),
        page('d', { description: 'z'.repeat(161), written: false }),
        page('e', { translated: false, description: null }),
      ]),
    ).toEqual([
      'TITLE_TOO_LONG:a',
      'DESCRIPTION_MISSING:b',
      'DESCRIPTION_TOO_LONG:c',
      'TRANSLATION_MISSING:e',
    ]);
  });

  it('finds duplicates regardless of case and spacing, and ignores hidden pages', () => {
    expect(
      codes([
        page('a', { title: 'Rose  Cake', description: 'Same' }),
        page('b', { title: 'rose cake', description: 'Same' }),
        page('c', { title: 'Rose Cake', description: 'Same', indexed: false }),
      ]),
    ).toEqual([
      'TITLE_DUPLICATE:a',
      'TITLE_DUPLICATE:b',
      'DESCRIPTION_DUPLICATE:a',
      'DESCRIPTION_DUPLICATE:b',
    ]);
  });
});

describe('SEO settings', () => {
  const row = (language: string, marketId: string | null, over: object = {}) => ({
    language,
    marketId,
    titleTemplates: {},
    defaultDescription: null,
    organization: null,
    ...over,
  });
  const rows = [
    row('en', null, {
      titleTemplates: { PRODUCT: '{name} - Shop' },
      defaultDescription: 'Brand',
      organization: { phone: '+971 4', name: 'Brand' },
    }),
    row('en', 'm1', { titleTemplates: { PAGE: '{name} - UAE' }, organization: { name: 'UAE' } }),
    row('ar', null, { titleTemplates: { PRODUCT: '{name} - متجر' } }),
  ];

  it('lets a market refine the brand, and keeps wording within its language', () => {
    const en = mergeSettings(rows, 'm1', 'en');
    expect(en.templates.PRODUCT).toBe('{name} - Shop');
    expect(en.templates.PAGE).toBe('{name} - UAE');
    expect(en.defaultDescription).toBe('Brand');
    const ar = mergeSettings(rows, 'm1', 'ar');
    expect(ar.templates.PAGE).toBe('{name} | {brand}');
    expect(ar.defaultDescription).toBeNull();
    expect(ar.organization).toEqual({ phone: '+971 4', name: 'UAE' });
    expect(mergeSettings(rows, 'other', 'en').organization.name).toBe('Brand');
  });

  it('prefers a typed title and shortens long summaries between words', () => {
    const settings = mergeSettings([], null, 'en');
    expect(titleFor(settings, 'PRODUCT', 'Typed', { name: 'N', brand: 'B' })).toBe('Typed');
    expect(titleFor(settings, 'PRODUCT', null, { name: 'N', brand: 'B' })).toBe('N | B');
    const short = shorten('word '.repeat(60))!;
    expect(short.length).toBeLessThanOrEqual(160);
    expect(short.endsWith('word…')).toBe(true);
    expect(shorten('  ')).toBeNull();
  });
});
