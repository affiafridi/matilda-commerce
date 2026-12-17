import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { Checkout } from '@/components/checkout';
import { BackArrow } from '@/components/icons';
import { cartIsEmpty, customerApi, getCustomer } from '@/lib/customer';
import { titled } from '@/lib/page-title';
import { api, getStore } from '@/lib/server';
import type { SavedAddress } from '@/components/address-book';
import { checkoutWords } from '@/lib/words';
import '@/styles/checkout.css';

type Props = { params: Promise<{ lang: string }> };

export const generateMetadata = titled((t) => t.checkout.title);

export default async function Page({ params }: Props) {
  const { lang } = await params;
  const store = await getStore(lang);
  const words = checkoutWords(store);
  if (!words) notFound();
  // Nothing to check out: go to the cart before anything of this page is drawn.
  if (await cartIsEmpty(store.market.code)) redirect(`${store.base}/cart`);
  const customer = await getCustomer();
  const saved = customer
    ? await customerApi<{ items: SavedAddress[] }>('/customer/addresses')
    : null;
  const areas = await api<{
    items: Array<{ id: string; code: string; name: string; deliverable: boolean }>;
  }>('/delivery/areas', store.query);
  return (
    <>
      <header className="site slim">
        <div className="row1">
          <Link className="back" href={`${store.base}/cart`}>
            <BackArrow />
            <span>{words.back}</span>
          </Link>
          <Link className="logo" href={store.home}>
            {/* eslint-disable-next-line @next/next/no-img-element -- the brand mark */}
            <img src={`/brands/${store.brand.themeKey}/logo.png`} alt={store.brand.name} />
          </Link>
          <p className="secure">
            <span>{words.secure}</span>
          </p>
        </div>
      </header>
      <Checkout
        shop={{ market: store.market.code, language: store.language.code }}
        timeZone={store.market.timezone}
        base={store.base}
        cities={(areas?.items ?? []).filter((a) => a.deliverable)}
        account={
          customer
            ? {
                name: customer.fullName,
                email: customer.email,
                phone: customer.phone ?? '',
                addresses: saved?.items ?? [],
              }
            : null
        }
        words={words}
      />
    </>
  );
}
