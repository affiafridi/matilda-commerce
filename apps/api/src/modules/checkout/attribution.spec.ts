import { classifyAttribution, classifyVisit } from './attribution';

describe('order origin', () => {
  it('works out the channel from what the visit carried', () => {
    const channel = (v: Parameters<typeof classifyVisit>[0]) => classifyVisit(v).channel;
    expect(channel({})).toBe('DIRECT');
    expect(channel({ referrer: 'https://www.google.ae/search?q=roses' })).toBe('ORGANIC_SEARCH');
    expect(channel({ referrer: 'https://www.google.com/', adClick: true })).toBe('PAID');
    expect(channel({ utmSource: 'google', utmMedium: 'cpc' })).toBe('PAID');
    expect(channel({ referrer: 'https://l.instagram.com/' })).toBe('SOCIAL');
    expect(channel({ utmSource: 'news', utmMedium: 'email' })).toBe('EMAIL');
    expect(channel({ referrer: 'https://blog.example.test/post' })).toBe('REFERRAL');
  });

  it('keeps no query strings, ignores the shop itself and keeps the first visit', () => {
    const stored = classifyAttribution(
      {
        referrer: 'https://www.shop.test/cart',
        landingPath: '/ae/en/roses?email=a@b.test',
        first: { referrer: 'https://google.com/search?q=private', at: '2027-01-01T00:00:00Z' },
      },
      ['shop.test'],
    );
    expect(stored).toMatchObject({
      channel: 'DIRECT',
      referrerHost: null,
      landingPath: '/ae/en/roses',
      first: { channel: 'ORGANIC_SEARCH', source: 'google', referrerHost: 'google.com' },
    });
    expect(JSON.stringify(stored)).not.toContain('private');
  });
});
