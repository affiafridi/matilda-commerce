import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AccountForms } from '@/components/account-forms';
import { AccountShell } from '@/components/account-shell';
import { customerApi, getCustomer, type OrderRow } from '@/lib/customer';
import { getStore } from '@/lib/server';
import { accountWords, meWords } from '@/lib/words';
import { OrdersList } from './orders-list';
import '@/styles/account.css';

type Props = {
  params: Promise<{ lang: string }>;
  searchParams: Promise<{ page?: string }>;
};

export const metadata: Metadata = { title: 'My account', robots: { index: false, follow: false } };

const LIMIT = 10;

/** Orders for a signed-in customer; the sign-in screen for everyone else. */
export default async function Page({ params, searchParams }: Props) {
  const store = await getStore((await params).lang);
  const customer = await getCustomer();

  if (!customer) {
    const data = accountWords(store);
    if (!data) notFound();
    return (
      <AccountForms
        view="login"
        token=""
        market={store.market.code}
        base={store.base}
        home={store.home}
        data={data}
      />
    );
  }

  const words = meWords(store);
  if (!words) notFound();
  const page = Math.max(1, Number.parseInt((await searchParams).page ?? '1', 10) || 1);
  const found = await customerApi<{ items: OrderRow[]; total: number }>('/customer/orders', {
    page: String(page),
    limit: String(LIMIT),
  });
  return (
    <AccountShell store={store} words={words.me}>
      <OrdersList
        store={store}
        words={words}
        orders={found?.items ?? []}
        page={page}
        pages={Math.ceil((found?.total ?? 0) / LIMIT)}
      />
    </AccountShell>
  );
}
