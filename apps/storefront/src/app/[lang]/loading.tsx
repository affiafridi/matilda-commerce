'use client';

import { usePathname } from 'next/navigation';
import { HomeSkeleton, PageSkeleton } from '@/components/skeletons';

/** The home page has its own shape; every other page without a loading screen shows a plain one. */
export default function Loading() {
  const path = usePathname();
  return /^\/(en|ar)?\/?$/.test(path) ? <HomeSkeleton /> : <PageSkeleton />;
}
