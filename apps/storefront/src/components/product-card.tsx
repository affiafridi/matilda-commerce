import Link from 'next/link';
import type { CSSProperties } from 'react';
import { translator } from '@/i18n';
import { href } from '@/lib/navigation';
import type { Store } from '@/lib/server';
import type { ProductCard as Product } from '@/lib/types';
import { buyWords } from '@/lib/words';
import { CardAdd } from './card-add';
import { Picture } from './picture';

/** "AED 265", or "From AED 265" when sizes cost more. */
export function Price({ store, product }: { store: Store; product: Product }) {
  const t = translator(store.language.code);
  return (
    <>
      {product.price.from && `${t('from')} `}
      <bdi>
        {product.price.currency} {product.price.display.replace(/\.00$/, '')}
      </bdi>
    </>
  );
}

/** The mockup's card. */
export function ProductCard({
  store,
  product,
  index = 0,
}: {
  store: Store;
  product: Product;
  index?: number;
}) {
  const words = buyWords(store);
  const to = href(store.base, { kind: 'PRODUCT', slug: product.slug });
  const photos = (product.images ?? []).flatMap((i) => i.urls.medium ?? []);
  const options = product.options ?? 0;
  const order: CSSProperties & Record<'--i', number> = { '--i': index };
  return (
    <article className="card" style={order}>
      <div className="ph" data-imgs={photos.length > 1 ? photos.join(' ') : undefined}>
        <Link href={to} tabIndex={-1} aria-hidden>
          <Picture image={product.image} sizes="(max-width: 980px) 50vw, 25vw" alt="" />
        </Link>
        {photos.length > 1 && (
          <span className="dots" aria-hidden>
            {photos.map((url, i) => (
              <i key={url} className={i === 0 ? 'on' : undefined} />
            ))}
          </span>
        )}
        {words && (
          <CardAdd
            slug={product.slug}
            name={product.name}
            options={options}
            language={store.language.code}
            market={store.market.code}
            href={to}
            words={words}
          />
        )}
      </div>
      <Link href={to} className="meta">
        <span>{product.name}</span>
        <span>
          <bdi>
            {product.price.currency} {product.price.display.replace(/\.00$/, '')}
          </bdi>
        </span>
      </Link>
    </article>
  );
}
