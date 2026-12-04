'use client';

import { use } from 'react';
import { PageEditor } from '@/components/content/page-editor';

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <PageEditor id={id} />;
}
