'use client';

import { useParams } from 'next/navigation';
import { OrderDetailScreen } from '@/components/orders/order-detail';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return <OrderDetailScreen orderId={id} />;
}
