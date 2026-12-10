import type { NextRequest } from 'next/server';
import { seoFile } from '@/lib/seo-file';

export const GET = (request: NextRequest) =>
  seoFile(request, '/robots.txt', 'text/plain; charset=utf-8');
