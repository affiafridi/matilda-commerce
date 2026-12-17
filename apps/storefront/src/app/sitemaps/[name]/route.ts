import type { NextRequest } from 'next/server';
import { seoFile } from '@/lib/seo-file';

export async function GET(request: NextRequest, context: { params: Promise<{ name: string }> }) {
  const { name } = await context.params;
  return seoFile(request, `/sitemaps/${encodeURIComponent(name)}`, 'application/xml');
}
