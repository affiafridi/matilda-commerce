import { isIP } from 'node:net';
import type { IncomingHttpHeaders } from 'node:http';
import { safeEqual } from '../../common/security/tokens';

export const PROXY_SECRET_HEADER = 'x-matilda-proxy-secret';
export const FORWARDED_HOST_HEADER = 'x-forwarded-host';
export const VISITOR_HEADER = 'x-matilda-visitor';
export const VISITOR_IP_HEADER = 'x-matilda-visitor-ip';

const HOSTNAME = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/;

/** Lowercases, drops the port and any trailing dot; returns null for anything that is not a hostname. */
export function normalizeHost(raw: string | undefined): string | null {
  if (!raw) return null;
  const host = raw.trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
  return host.length <= 253 && HOSTNAME.test(host) ? host : null;
}

function first(value: string | string[] | undefined): string | undefined {
  const v = Array.isArray(value) ? value[0] : value;
  return v?.split(',')[0]?.trim();
}

/**
 * The hostname the visitor used. `X-Forwarded-Host` is honoured only when the caller proves it is
 * our own Next.js server via the shared proxy secret; otherwise the connection's `Host` is used.
 * Brand headers or query parameters are never read: the brand always comes from the host.
 */
export function requestHost(
  headers: IncomingHttpHeaders,
  proxySecret: string | undefined,
): string | null {
  const forwarded = first(headers[FORWARDED_HOST_HEADER]);
  const presented = first(headers[PROXY_SECRET_HEADER]);
  if (forwarded && proxySecret && presented && safeEqual(presented, proxySecret)) {
    return normalizeHost(forwarded);
  }
  return normalizeHost(first(headers.host));
}

/**
 * A page read made by our own website server. It serves every visitor from one address, so the
 * per-address request limit must not count it. Requests it only passes on for a visitor's browser
 * are marked and stay limited.
 */
export function isStorefrontRead(
  method: string,
  headers: IncomingHttpHeaders,
  proxySecret: string | undefined,
): boolean {
  const presented = first(headers[PROXY_SECRET_HEADER]);
  if (headers[VISITOR_HEADER]) return false;
  return method === 'GET' && !!proxySecret && !!presented && safeEqual(presented, proxySecret);
}

/**
 * Whom a request limit counts. The storefront calls the API for every visitor from one address, so
 * it names the visitor's own address; that is believed only together with the proxy secret.
 */
export function limitTracker(
  headers: IncomingHttpHeaders,
  ip: string,
  proxySecret: string | undefined,
): string {
  const presented = first(headers[PROXY_SECRET_HEADER]);
  const visitor = first(headers[VISITOR_IP_HEADER]);
  const trusted = !!proxySecret && !!presented && safeEqual(presented, proxySecret);
  return trusted && visitor && isIP(visitor) ? visitor : ip;
}
