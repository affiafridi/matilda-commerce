import { notFound } from 'next/navigation';
import { AccountForms } from '@/components/account-forms';
import { titled } from '@/lib/page-title';
import { getStore } from '@/lib/server';
import { accountWords } from '@/lib/words';
import '@/styles/account.css';

type Props = {
  params: Promise<{ lang: string }>;
  searchParams: Promise<{ token?: string | string[] }>;
};

export const generateMetadata = titled((t) => t.account.regdH, { referrer: 'no-referrer' });

export default async function Page({ params, searchParams }: Props) {
  const store = await getStore((await params).lang);
  const data = accountWords(store);
  if (!data) notFound();
  const { token } = await searchParams;
  return (
    <AccountForms
      view="verify"
      token={typeof token === 'string' ? token : ''}
      market={store.market.code}
      base={store.base}
      home={store.home}
      data={data}
    />
  );
}
