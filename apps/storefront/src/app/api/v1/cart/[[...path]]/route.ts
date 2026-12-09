import { type NextRequest, NextResponse } from 'next/server';
import { type ApiCart, describeCart } from '@/lib/cart-view';
import { answerHeaders, forward } from '@/lib/forward';

/** Only these cart calls are passed on. */
const ALLOWED: Record<string, RegExp> = {
  GET: /^$/,
  POST: /^lines$/,
  PATCH: /^lines\/[0-9a-f-]{36}$/,
  PUT: /^coupon$/,
  DELETE: /^(lines\/[0-9a-f-]{36}|coupon)$/,
};

type Context = { params: Promise<{ path?: string[] }> };

/**
 * The browser's cart calls go through here, with the shop's hostname and the cart cookie. The API
 * checks the page's origin, the items and every price. On the way back, product names and photos
 * are added so the cart can be shown.
 */
async function pass(request: NextRequest, { params }: Context) {
  const path = ((await params).path ?? []).join('/');
  if (!ALLOWED[request.method]?.test(path)) return new NextResponse(null, { status: 404 });
  const query = new URLSearchParams(request.nextUrl.search);
  const language = query.get('lang') === 'ar' ? 'ar' : 'en';
  const market = query.get('market') ?? '';
  const body = ['GET', 'DELETE'].includes(request.method) ? undefined : await request.text();
  const res = await forward(request, `/cart${path ? `/${path}` : ''}`, body);
  const data = (await res.json().catch(() => ({}))) as { cart?: ApiCart | null };
  const out = res.ok
    ? { cart: data.cart ? await describeCart(data.cart, language, market) : null }
    : data;
  return NextResponse.json(out, { status: res.status, headers: answerHeaders(res) });
}

export { pass as DELETE, pass as GET, pass as PATCH, pass as POST, pass as PUT };
