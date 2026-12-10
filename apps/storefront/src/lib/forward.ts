import type { NextRequest } from 'next/server';

const API = `${(process.env.API_INTERNAL_URL?.trim() || 'http://localhost:4000').replace(/\/+$/, '')}/api/v1`;

/** The cookie that holds the random value the API gave the visitor's cookie choice. */
export const CONSENT_COOKIE = 'mf_cv';
export const consentVisitor = (request: NextRequest) =>
  request.cookies.get(CONSENT_COOKIE)?.value ?? '';

/**
 * Passes one browser call on to the API, with the shop's hostname, the visitor's cookie and the
 * page it came from. The API checks the origin, the items and every price. Callers decide which
 * paths may come through.
 */
export function forward(request: NextRequest, path: string, body: string | undefined) {
  const params = request.nextUrl.searchParams;
  const market = params.get('market') ?? '';
  // Paging is the only thing besides the market that a browser may add.
  const paging = ['page', 'limit']
    .filter((name) => params.has(name))
    .map((name) => `&${name}=${encodeURIComponent(params.get(name) ?? '')}`)
    .join('');
  // The header in which the server in front of this one puts the visitor's address. Unset means
  // none is trusted: a visitor could write the header themselves and dodge the request limit.
  const ipHeader = process.env.CLIENT_IP_HEADER?.trim();
  const visitorIp = ipHeader ? request.headers.get(ipHeader) : null;
  return fetch(`${API}${path}?market=${encodeURIComponent(market)}${paging}`, {
    method: request.method,
    headers: {
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      Cookie: request.headers.get('cookie') ?? '',
      Origin: request.headers.get('origin') ?? '',
      'X-Forwarded-Host': request.headers.get('host') ?? '',
      'X-Matilda-Proxy-Secret': process.env.TRUSTED_PROXY_SECRET ?? '',
      'X-Matilda-Visitor': '1',
      // The signed-in customer's own token; the API checks it against the session.
      ...(request.headers.get('x-csrf-token') && {
        'X-CSRF-Token': request.headers.get('x-csrf-token') ?? '',
      }),
      ...(visitorIp && { 'X-Matilda-Visitor-Ip': visitorIp }),
      // The random value of the visitor's cookie choice, so an order notes which choice was in force.
      ...(consentVisitor(request) && { 'X-Consent-Visitor': consentVisitor(request) }),
    },
    body,
    cache: 'no-store',
  });
}

/** The API's cookies go back to the browser; the answer is never stored. */
export function answerHeaders(res: Response) {
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  for (const cookie of res.headers.getSetCookie()) headers.append('Set-Cookie', cookie);
  return headers;
}
