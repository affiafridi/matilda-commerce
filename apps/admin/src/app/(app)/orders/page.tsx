'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { OrdersScreen } from '@/components/orders/orders-screen';

/** The view in the address (links from Home) starts the list; a new address starts it afresh. */
function OrdersFromAddress() {
  const view = useSearchParams().get('view') ?? 'all';
  return <OrdersScreen key={view} startView={view} />;
}

export default function Page() {
  return (
    <Suspense>
      <OrdersFromAddress />
    </Suspense>
  );
}
