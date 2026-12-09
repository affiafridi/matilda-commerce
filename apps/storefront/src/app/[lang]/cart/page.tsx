import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CartPage } from '@/components/cart-page';
import { ProductCard } from '@/components/product-card';
import { Scroller } from '@/components/rows';
import { api, getStore } from '@/lib/server';
import type { ProductCard as Card } from '@/lib/types';
import { cartWords } from '@/lib/words';
import { themeOf } from '@/themes';
import '@/styles/cart.css';

type Props = { params: Promise<{ lang: string }> };

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function Page({ params }: Props) {
  const { lang } = await params;
  const store = await getStore(lang);
  const { theme, say } = themeOf(store);
  const words = cartWords(store);
  if (!theme || !words) notFound();
  const small = await api<{ items: Card[] }>('/catalog/products', {
    ...store.query,
    maxPrice: theme.cartExtras.maxPrice,
    limit: '10',
  });
  return (
    <CartPage
      shop={{ market: store.market.code, language: store.language.code }}
      base={store.base}
      home={store.home}
      vat={say(theme.text.vat)}
      words={words}
      payments={
        <div className="paysum">
          {theme.payments.map(([file, name]) => (
            <span key={file}>
              {/* eslint-disable-next-line @next/next/no-img-element -- small logos */}
              <img src={`/brands/${store.brand.themeKey}/pay/${file}`} alt={name} />
            </span>
          ))}
        </div>
      }
    >
      {!!small?.items.length && (
        <div className="home">
          <div className="band">
            <Scroller
              id="xh"
              title={words.extra}
              track="rail"
              words={{ back: say(theme.text.back), more: say(theme.text.more) }}
            >
              {small.items.map((p, i) => (
                <ProductCard key={p.id} store={store} product={p} index={i} />
              ))}
            </Scroller>
          </div>
        </div>
      )}
    </CartPage>
  );
}
