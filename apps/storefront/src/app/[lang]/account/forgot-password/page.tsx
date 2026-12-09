import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AccountForms } from '@/components/account-forms';
import { getStore } from '@/lib/server';
import { accountWords } from '@/lib/words';
import '@/styles/account.css';

export const metadata: Metadata = {
  title: 'Forgot password',
  robots: { index: false, follow: false },
};

export default async function Page({ params }: { params: Promise<{ lang: string }> }) {
  const store = await getStore((await params).lang);
  const data = accountWords(store);
  if (!data) notFound();
  return (
    <AccountForms
      view="forgot"
      token=""
      market={store.market.code}
      base={store.base}
      home={store.home}
      data={data}
    />
  );
}
