import { type NextRequest, NextResponse } from 'next/server';
import { CSRF_COOKIE } from '@/lib/csrf';
import { answerHeaders, forward } from '@/lib/forward';

/**
 * Only these customer calls are passed on, each with its method. The API checks the session, the
 * brand, the origin and the CSRF token; this list only keeps the browser to what the shop uses.
 */
const ALLOWED: Record<string, RegExp> = {
  GET: /^(me|addresses|reviews\/product\/[0-9a-f-]{36}|orders\/[0-9a-f-]{36}\/documents\/[0-9a-f-]{36}\/print)$/,
  POST: /^(auth\/(register|verify-email|login|forgot-password|reset-password|logout)|me\/password|me\/deletion-request|addresses|reviews)$/,
  PATCH: /^(me|addresses\/[0-9a-f-]{36})$/,
  DELETE: /^(addresses|reviews)\/[0-9a-f-]{36}$/,
};

type Context = { params: Promise<{ path?: string[] }> };

async function handle(request: NextRequest, { params }: Context) {
  const path = ((await params).path ?? []).join('/');
  if (!ALLOWED[request.method]?.test(path)) return new NextResponse(null, { status: 404 });
  const body =
    request.method === 'GET' || request.method === 'DELETE' ? undefined : await request.text();
  const res = await forward(request, `/customer/${path}`, body);
  const headers = answerHeaders(res);

  if (path.endsWith('/print')) {
    return new NextResponse(await res.text(), {
      status: res.status,
      headers: {
        ...Object.fromEntries(headers),
        'Content-Type': res.headers.get('content-type') ?? 'text/html',
      },
    });
  }
  const secure = request.headers.get('x-forwarded-proto') === 'https' ? '; Secure' : '';
  const base = `${CSRF_COOKIE}=; Path=/; SameSite=Strict${secure}`;
  const ended = path === 'auth/logout' || path === 'me/deletion-request';
  if (ended && res.ok) headers.append('Set-Cookie', `${base}; Max-Age=0`);

  const data: unknown = res.status === 204 ? null : await res.json().catch(() => ({}));
  if (path === 'auth/login' && res.ok && data && typeof data === 'object') {
    const { csrfToken } = data as { csrfToken?: string };
    // Same lifetime as the session cookie the API just set.
    const maxAge = res.headers
      .getSetCookie()
      .join(';')
      .match(/Max-Age=(\d+)/i)?.[1];
    if (csrfToken) {
      headers.append(
        'Set-Cookie',
        `${CSRF_COOKIE}=${encodeURIComponent(csrfToken)}; Path=/; SameSite=Strict${secure}${maxAge ? `; Max-Age=${maxAge}` : ''}`,
      );
    }
    return NextResponse.json({}, { status: res.status, headers });
  }
  if (res.status === 204 || data === null) return new NextResponse(null, { status: 204, headers });
  return NextResponse.json(data, { status: res.status, headers });
}

export { handle as DELETE, handle as GET, handle as PATCH, handle as POST };
