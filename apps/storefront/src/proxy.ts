import { type NextRequest, NextResponse } from 'next/server';

/**
 * English has no prefix in the address (/birthday); other languages have one (/ar/birthday).
 * Inside the app every page lives under its language, so English is added here, unseen.
 */
export function proxy(request: NextRequest) {
  const url = request.nextUrl.clone();
  const [, first = ''] = url.pathname.split('/');
  if (first === 'ar') return NextResponse.next();
  if (first === 'en') {
    // One address per page: the spelled-out English one moves to the plain one.
    url.pathname = url.pathname.slice(3) || '/';
    return NextResponse.redirect(url, 308);
  }
  url.pathname = `/en${url.pathname === '/' ? '' : url.pathname}`;
  return NextResponse.rewrite(url);
}

// Files, the framework's own addresses and the API are left alone.
export const config = { matcher: ['/((?!_next|api/|brands/|.*\\.).*)'] };
