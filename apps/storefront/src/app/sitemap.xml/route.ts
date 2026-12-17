import type { NextRequest } from 'next/server';
import { seoFile } from '@/lib/seo-file';

export const GET = (request: NextRequest) => seoFile(request, '/sitemap.xml', 'application/xml');
