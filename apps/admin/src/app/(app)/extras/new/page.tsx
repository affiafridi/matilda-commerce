'use client';

import { Suspense } from 'react';
import { ExtrasEditor } from '@/components/catalog/extras-editor';

export default function Page() {
  return (
    <Suspense>
      <ExtrasEditor id={null} />
    </Suspense>
  );
}
