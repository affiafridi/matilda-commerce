'use client';

import Link from 'next/link';
import { HomeOverview } from '@/components/home/home-overview';
import { HomePeriod } from '@/components/home/home-period';
import { PageHeader } from '@/components/ui/kit';
import { useCan } from '@/lib/auth';

export default function HomePage() {
  const canCreate = useCan('orders.create');

  return (
    <div>
      <PageHeader
        title="Today"
        actions={
          canCreate && (
            <Link
              href="/orders/new"
              className="inline-flex h-8 items-center rounded-md bg-action px-3 text-[13px] font-medium text-action-ink hover:bg-action-hover"
            >
              Create order
            </Link>
          )
        }
      />
      <HomeOverview />
      <HomePeriod />
    </div>
  );
}
