import { isStorefrontRead, limitTracker } from './host';

const secret = 's'.repeat(32);
const headers = { 'x-matilda-proxy-secret': secret };

describe('isStorefrontRead', () => {
  it('is true only for a read that carries the right secret', () => {
    expect(isStorefrontRead('GET', headers, secret)).toBe(true);
    expect(isStorefrontRead('GET', { ...headers, 'x-matilda-visitor': '1' }, secret)).toBe(false);
    expect(isStorefrontRead('POST', headers, secret)).toBe(false);
    expect(isStorefrontRead('GET', {}, secret)).toBe(false);
    expect(isStorefrontRead('GET', { 'x-matilda-proxy-secret': 'wrong' }, secret)).toBe(false);
    expect(isStorefrontRead('GET', headers, undefined)).toBe(false);
  });
});

describe('limitTracker', () => {
  const visitor = { 'x-matilda-visitor-ip': '203.0.113.7' };

  it('counts the visitor the storefront names, and nobody else can name one', () => {
    expect(limitTracker({ ...headers, ...visitor }, '10.0.0.1', secret)).toBe('203.0.113.7');
    expect(limitTracker(visitor, '10.0.0.1', secret)).toBe('10.0.0.1');
    expect(limitTracker({ ...headers, ...visitor }, '10.0.0.1', undefined)).toBe('10.0.0.1');
    const junk = { ...headers, 'x-matilda-visitor-ip': 'not-an-address' };
    expect(limitTracker(junk, '10.0.0.1', secret)).toBe('10.0.0.1');
  });
});
