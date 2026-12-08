import Link from 'next/link';
import { translator } from '@/i18n';
import { href } from '@/lib/navigation';
import type { Store } from '@/lib/server';
import type { ProductCard as Product } from '@/lib/types';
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

export function ProductCard({ store, product }: { store: Store; product: Product }) {
  return (
    <Link className="p" href={href(store.base, { kind: 'PRODUCT', slug: product.slug })}>
      <figure>
        <Picture image={product.image} sizes="(max-width: 980px) 50vw, 33vw" alt="" />
      </figure>
      <div>
        <span>{product.name}</span>
        <span className="muted">
          <Price store={store} product={product} />
        </span>
      </div>
    </Link>
  );
}
