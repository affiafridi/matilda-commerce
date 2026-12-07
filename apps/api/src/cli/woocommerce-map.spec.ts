import {
  attributesOf,
  imageUrls,
  kindOf,
  parseCsv,
  plainText,
  planCategories,
  stemCount,
  suggestColours,
  toMinorUnits,
} from './woocommerce-map';

describe('WooCommerce export mapping', () => {
  it('parses quoted fields with commas, quotes and line breaks', () => {
    expect(parseCsv('\uFEFFName,Note\r\n"A, B","say ""hi""\nthere"\r\n')).toEqual([
      { Name: 'A, B', Note: 'say "hi"\nthere' },
    ]);
  });

  it('keeps escaped commas inside an attribute value', () => {
    const row = { 'Attribute 1 name': 'Size', 'Attribute 1 value(s)': '10 pcs, a\\, b' };
    expect(attributesOf(row)).toEqual([{ name: 'Size', values: ['10 pcs', 'a, b'] }]);
  });

  it('separates flowers from cakes, balloons and cards', () => {
    expect(kindOf({ Name: 'Red Roses Box' })).toBe('flower');
    expect(kindOf({ Name: 'Mango Vanilla', 'Attribute 1 name': 'Flavor' })).toBe('cake');
    expect(kindOf({ Name: 'Gold Color Balloons' })).toBe('balloon');
    expect(kindOf({ Name: 'Flork Balloon Cake' })).toBe('cake');
    expect(kindOf({ Name: 'Thank You Card' })).toBe('card');
  });

  it('reads stem counts and exact prices', () => {
    expect(stemCount('21 pcs')).toBe(21);
    expect(stemCount('1 Pc')).toBe(1);
    expect(stemCount('1 kg')).toBeNull();
    expect(toMinorUnits('130')).toBe(13000);
    expect(toMinorUnits('19.9')).toBe(1990);
    expect(toMinorUnits('')).toBeNull();
  });

  it('reduces HTML to plain text', () => {
    expect(plainText('<p>Fresh &amp; bright</p>\\n<ul><li>Roses</li></ul>')).toBe(
      'Fresh & bright\n\n- Roses',
    );
  });

  it('suggests colours from the name', () => {
    expect(suggestColours({ Name: 'Pink & White Eid Dream' })).toEqual(['pink', 'white']);
    expect(suggestColours({ Name: 'Matilda Signature' })).toEqual([]);
  });

  it('turns promotions into collections and drops noise categories', () => {
    expect(
      planCategories(
        'Floral Selection > Roses, Promotion > Best Sellers, New Arrival, Colors > Pink, Variation > Cards',
      ),
    ).toEqual({ categories: [['Flowers', 'Roses']], collections: ['Best Sellers'] });
  });
});

describe('imageUrls', () => {
  it('keeps only HTTPS pictures of the shop itself', () => {
    expect(
      imageUrls('http://shop.test/a.jpg, https://evil.test/b.jpg, not a url', 'shop.test'),
    ).toEqual(['https://shop.test/a.jpg']);
  });
});
