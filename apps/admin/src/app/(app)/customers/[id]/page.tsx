'use client';

import { useParams } from 'next/navigation';
import { CustomerProfileScreen } from '@/components/orders/customer-profile';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return <CustomerProfileScreen customerId={id} />;
}
