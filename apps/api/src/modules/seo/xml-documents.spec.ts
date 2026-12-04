import { checkFeedItem, type FeedCandidate, googleFeed } from './feeds/google-feed';
import { robotsTxt } from './sitemaps/robots-txt';
import { sitemapIndex, urlSet } from './sitemaps/sitemap-xml';
import { xmlText } from './xml';

const candidate: FeedCandidate = {
  id: 'p1',
  groupId: null,
  title: 'Rose & "Lily" <box>',
  description: 'Fresh.',
  link: 'https://shop.test/ae/en/products/rose?a=1&b=2',
  imageLink: 'https://shop.test/image',
  additionalImages: [],
  inStock: true,
  price: '125.00 AED',
  salePrice: null,
  brand: 'Matilda',
};

describe('published XML', () => {
  it('escapes markup and drops characters XML cannot carry', () => {
    expect(xmlText('a<b>&"\'')).toBe('a&lt;b&gt;&amp;&quot;&apos;');
    expect(xmlText('a\u0000b\u000Bc\uD800d ورد 🌹')).toBe('abcd ورد 🌹');
  });

  it('writes sitemaps', () => {
    const xml = urlSet([
      {
        loc: 'https://shop.test/ae/en?x=1&y=2',
        lastModified: new Date('2026-12-04T10:00:00Z'),
      },
    ]);
    expect(xml).toContain('<loc>https://shop.test/ae/en?x=1&amp;y=2</loc>');
    expect(xml).toContain('<lastmod>2026-12-04T10:00:00.000Z</lastmod>');
    expect(sitemapIndex(['https://shop.test/a.xml'])).toContain(
      '<sitemap><loc>https://shop.test/a.xml</loc></sitemap>',
    );
  });

  it('lists only complete products and names what is missing', () => {
    expect(
      checkFeedItem({ ...candidate, description: ' ', imageLink: '/relative', price: null }),
    ).toEqual({ missing: ['description', 'image_link', 'price'] });
    const checked = checkFeedItem({ ...candidate, title: 'x'.repeat(200) });
    if (!('item' in checked)) throw new Error('expected an item');
    expect(checked.item.title).toHaveLength(150);
    const xml = googleFeed({ title: 'Shop', link: 'https://shop.test', description: 'd' }, [
      { ...checked.item, title: candidate.title! },
    ]);
    expect(xml).toContain('<g:title>Rose &amp; &quot;Lily&quot; &lt;box&gt;</g:title>');
    expect(xml).toContain('<g:availability>in_stock</g:availability>');
    expect(xml).not.toContain('<g:sale_price>');
  });

  it('writes robots rules', () => {
    expect(robotsTxt([], 'https://shop.test/sitemap.xml')).toBe(
      'User-agent: *\nAllow: /\n\nSitemap: https://shop.test/sitemap.xml\n',
    );
    expect(robotsTxt([{ userAgent: 'Bot', allow: [], disallow: [] }], null)).toBe(
      'User-agent: Bot\nDisallow:\n',
    );
  });
});
