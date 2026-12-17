'use client';

import { useParams } from 'next/navigation';
import { Suspense } from 'react';
import { ExtrasEditor } from '@/components/catalog/extras-editor';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return (
    <Suspense>
      <ExtrasEditor id={id} />
    </Suspense>
  );
}
