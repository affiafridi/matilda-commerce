/**
 * The cookie that carries the signed-in customer's CSRF token to the page's own script, which sends
 * it back in the `X-CSRF-Token` header. Another site cannot read it, so it cannot make the request.
 */
export const CSRF_COOKIE = 'mf_csrf';

/** The token for a request from the browser, or an empty string when signed out. */
export function csrfToken(): string {
  const found = document.cookie.split('; ').find((c) => c.startsWith(`${CSRF_COOKIE}=`));
  return found ? decodeURIComponent(found.slice(CSRF_COOKIE.length + 1)) : '';
}
