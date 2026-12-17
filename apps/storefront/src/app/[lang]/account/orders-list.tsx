import Link from 'next/link';
import { Picture } from '@/components/picture';
import { type OrderRow, productPictures } from '@/lib/customer';
import { dayText, todayIn } from '@/lib/dates';
import { money } from '@/lib/money';
import { statusOf } from '@/lib/order-status';
import type { Store } from '@/lib/server';
import type { MeWords } from '@/lib/words';

const Arrow = () => (
  <svg className="go" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
    <path d="m9 5 7 7-7 7" fill="none" stroke="currentColor" strokeWidth="1.3" />
  </svg>
);

/** A customer's orders, one panel each, newest first. */
export async function OrdersList({
  store,
  words,
  orders,
  page,
  pages,
}: {
  store: Store;
  words: MeWords;
  orders: OrderRow[];
  page: number;
  pages: number;
}) {
  const { language, market } = store;
  if (!orders.length) {
    return (
      <div className="empty">
        <p>{words.me.emptyP}</p>
        <a className="btn" href={store.home}>
          {words.me.emptyBtn}
        </a>
      </div>
    );
  }
  const pictures = await productPictures(
    store,
    orders.map((o) => o.lines[0]?.productId ?? null),
  );
  const today = todayIn(market.timezone);
  return (
    <>
      {orders.map((o) => {
        const first = o.lines[0];
        const state = statusOf(o, words);
        const like = { currency: o.currency, display: '0.00' };
        const name = first ? (first.name[language.code] ?? first.name.en) : o.number;
        return (
          <Link className="orow" key={o.id} href={`${store.base}/account/orders/${o.id}`}>
            {pictures.get(first?.productId ?? '') ? (
              <Picture image={pictures.get(first?.productId ?? '') ?? null} sizes="64px" alt="" />
            ) : (
              <span className="nopic" aria-hidden />
            )}
            <div>
              <p className="name">
                {name}
                {o.lines.length > 1 && ` +${o.lines.length - 1}`}
                <span className={`state ${state.mark}`}>{state.label}</span>
              </p>
              <p className="sub">
                <span dir="ltr">{o.number}</span>
                {o.deliveryDate &&
                  ` · ${dayText(language.code, words.shared, today, o.deliveryDate)}`}
              </p>
            </div>
            <p className="tot">{money(like, o.totalMinor)}</p>
            <Arrow />
          </Link>
        );
      })}
      {pages > 1 && (
        <p className="note">
          {page > 1 ? (
            <Link className="u" href={`${store.base}/account?page=${page - 1}`}>
              {words.me.newer}
            </Link>
          ) : (
            <span />
          )}
          {page < pages && (
            <Link className="u" href={`${store.base}/account?page=${page + 1}`}>
              {words.me.older}
            </Link>
          )}
        </p>
      )}
    </>
  );
}
