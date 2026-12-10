import { type NextRequest, NextResponse } from 'next/server';

const API = `${(process.env.API_INTERNAL_URL?.trim() || 'http://localhost:4000').replace(/\/+$/, '')}/api/v1`;

/**
 * A file search engines fetch (robots.txt, sitemaps), made by the API for the site that was asked.
 * Until the site is switched on for search engines (STOREFRONT_INDEXABLE) robots.txt keeps them out.
 */
export async function seoFile(request: NextRequest, path: string, fallbackType: string) {
  if (path === '/robots.txt' && process.env.STOREFRONT_INDEXABLE !== 'true') {
    return new NextResponse('User-agent: *\nDisallow: /\n', {
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
  const res = await fetch(`${API}/seo${path}`, {
    headers: {
      'X-Forwarded-Host': request.headers.get('host') ?? '',
      'X-Matilda-Proxy-Secret': process.env.TRUSTED_PROXY_SECRET ?? '',
    },
    next: { revalidate: 300 },
  }).catch(() => null);
  if (!res?.ok) return new NextResponse('Not found', { status: 404 });
  return new NextResponse(await res.text(), {
    headers: {
      'Content-Type': res.headers.get('content-type') ?? fallbackType,
      'Cache-Control': 'public, max-age=300, stale-while-revalidate=600',
    },
  });
}
