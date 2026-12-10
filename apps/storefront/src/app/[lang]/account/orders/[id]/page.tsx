import type { Metadata } from 'next';
import Link from 'next/link';
import type { CSSProperties } from 'react';
import { notFound } from 'next/navigation';
import { AccountShell } from '@/components/account-shell';
import { Picture } from '@/components/picture';
import { type AccountOrder, customerApi, productPictures, requireCustomer } from '@/lib/customer';
import { dayText, slotText, todayIn } from '@/lib/dates';
import { money } from '@/lib/money';
import { stageOf } from '@/lib/order-stage';
import { statusOf } from '@/lib/order-status';
import { api, getStore } from '@/lib/server';
import { meWords } from '@/lib/words';

type Props = { params: Promise<{ lang: string; id: string }> };

export const metadata: Metadata = { title: 'Order', robots: { index: false, follow: false } };

export default async function Page({ params }: Props) {
  const { lang, id } = await params;
  const store = await getStore(lang);
  await requireCustomer(store);
  const words = meWords(store);
  if (!words || !/^[0-9a-f-]{36}$/.test(id)) notFound();
  const order = await customerApi<AccountOrder>(`/customer/orders/${id}`);
  if (!order) notFound();

  const { me, shared } = words;
  const { language, market } = store;
  const [documents, pictures, areas] = await Promise.all([
    customerApi<{ items: Array<{ id: string; kind: string }> }>(`/customer/orders/${id}/documents`),
    productPictures(
      store,
      order.lines.map((l) => l.productId),
    ),
    api<{ items: Array<{ id: string; name: string }> }>('/delivery/areas', store.query),
  ]);
  const invoice =
    documents?.items.find((d) => d.kind === 'INVOICE') ??
    documents?.items.find((d) => d.kind === 'RECEIPT');

  const state = statusOf(order, words);
  const at = stageOf(order);
  const like = { currency: order.totals.currency, display: '0.00' };
  const price = (minor: number) => money(like, minor);
  const { date, start, end } = order.delivery;
  const when = [
    date && dayText(language.code, shared, todayIn(market.timezone), date),
    start && end && slotText(language.code, { start, end }),
  ].filter(Boolean);
  const area = areas?.items.find((a) => a.id === order.deliveryAddress?.areaId)?.name;
  const paid = order.paymentStatus === 'PAID';
  const cancelled = order.status === 'CANCELLED';
  const steps = [shared.received, shared.arranging, shared.onWay, shared.delivered];

  const progress: CSSProperties & { '--done': string } = { '--done': `${at * 25}%` };
  return (
    <AccountShell store={store} words={me}>
      <Link className="back" href={`${store.base}/account`}>
        <svg className="flip" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M20 12H5m6-6-6 6 6 6" fill="none" stroke="currentColor" strokeWidth="1.4" />
        </svg>
        <span>{me.back}</span>
      </Link>
      <div className="head">
        <div>
          <p className="no" dir="ltr">
            {order.number}
          </p>
          <h1>{state.label}</h1>
        </div>
        <div className="acts">
          {invoice && (
            <a
              className="u"
              target="_blank"
              rel="noopener"
              href={`/api/v1/customer/orders/${id}/documents/${invoice.id}/print?market=${market.code}`}
            >
              {me.odInvoice}
            </a>
          )}
        </div>
      </div>
      {market.orderTrackingEnabled && !cancelled && (
        <div className="panel">
          <ol className="steps" aria-label={shared.progress} style={progress}>
            {steps.map((label, i) => (
              <li
                key={label}
                className={i <= at ? 'on' : undefined}
                aria-current={i === at ? 'step' : undefined}
              >
                {label}
              </li>
            ))}
          </ol>
        </div>
      )}
      {cancelled && <p className="note">{me.cancelledNote}</p>}
      <div className="cols">
        <div>
          {order.lines.map((line, i) => (
            <div className="line" key={i}>
              {pictures.get(line.productId ?? '') ? (
                <Picture image={pictures.get(line.productId ?? '') ?? null} sizes="56px" alt="" />
              ) : (
                <span className="nopic" aria-hidden />
              )}
              <div>
                {line.name[language.code] ?? line.name.en}
                {line.quantity > 1 && ` × ${line.quantity}`}
              </div>
              <span>{price(line.totalMinor)}</span>
            </div>
          ))}
          <div className="sum">
            <div>
              <span className="muted">{me.sub}</span>
              <span>{price(order.totals.subtotalMinor)}</span>
            </div>
            {order.totals.discountMinor > 0 && (
              <div>
                <span className="muted">{shared.discount}</span>
                <span>− {price(order.totals.discountMinor)}</span>
              </div>
            )}
            <div>
              <span className="muted">{me.delivery}</span>
              <span>{price(order.totals.deliveryFeeMinor)}</span>
            </div>
            <div className="grand">
              <span>{paid ? me.paid : cancelled ? shared.total : me.due}</span>
              <span>
                {price(
                  paid || cancelled
                    ? order.totals.totalMinor
                    : order.totals.totalMinor - order.totals.paidMinor,
                )}
              </span>
            </div>
          </div>
        </div>
        <div className="facts">
          <div>
            <h2>{me.to}</h2>
            {order.recipientName}
            <br />
            <span className="muted">
              {[order.deliveryAddress?.line1, order.deliveryAddress?.city, area]
                .filter(Boolean)
                .join(', ')}
            </span>
          </div>
          <div>
            <h2>{me.when}</h2>
            {when.join(' · ')}
          </div>
          {order.giftMessage && (
            <div>
              <h2>{me.msg}</h2>“{order.giftMessage}”
            </div>
          )}
          {order.instructions && (
            <div>
              <h2>{me.yourNote}</h2>
              {order.instructions}
            </div>
          )}
        </div>
      </div>
    </AccountShell>
  );
}
