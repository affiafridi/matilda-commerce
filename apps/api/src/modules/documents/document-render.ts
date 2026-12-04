import { createHash } from 'node:crypto';
import { formatMoney } from '../notifications/notification-content';

/** What is frozen into an issued document: nothing is read from the live order afterwards. */
export interface DocumentSnapshot {
  kind: 'INVOICE' | 'RECEIPT' | 'CREDIT_NOTE';
  number: string;
  issuedAt: string;
  currency: string;
  seller: {
    legalName: string;
    brandName: string;
    country: string;
    taxRegistrationNumber: string | null;
  };
  buyer: {
    name: string;
    email: string;
    phone: string;
    address: Record<string, unknown> | null;
  };
  orderNumber: string;
  lines: {
    name: string;
    sku: string | null;
    options: string | null;
    quantity: number;
    unitMinor: number;
    totalMinor: number;
  }[];
  totals: Record<string, string | number | boolean | null>;
}

/** The same content always gives the same hash, so a changed document is detectable. */
export function contentHash(snapshot: Omit<DocumentSnapshot, 'issuedAt'>): string {
  const sorted = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(sorted)
      : value && typeof value === 'object'
        ? Object.fromEntries(
            Object.entries(value as Record<string, unknown>)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([k, v]) => [k, sorted(v)]),
          )
        : value;
  return createHash('sha256')
    .update(JSON.stringify(sorted(snapshot)))
    .digest('hex');
}

const esc = (value: unknown): string =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const TITLE = {
  INVOICE: 'Invoice',
  RECEIPT: 'Payment receipt',
  CREDIT_NOTE: 'Credit note',
} as const;

const addressLines = (address: Record<string, unknown> | null): string[] =>
  address
    ? Object.values(address)
        .filter((v): v is string => typeof v === 'string' && v.trim() !== '')
        .map((v) => v.trim())
    : [];

/**
 * A self-contained printable page (A4, no scripts, no external files): the browser's "save as PDF"
 * produces the PDF until a PDF library is approved (D6-11). Everything is escaped. A document with
 * no tax registration number is titled plainly, never "Tax invoice".
 */
export function renderDocumentHtml(doc: DocumentSnapshot): string {
  const money = (minor: number) => formatMoney(minor, doc.currency);
  const t = doc.totals;
  const num = (key: string): number => (typeof t[key] === 'number' ? (t[key] as number) : 0);
  const title =
    doc.kind === 'INVOICE' && doc.seller.taxRegistrationNumber ? 'Tax invoice' : TITLE[doc.kind];
  const rows = doc.lines
    .map(
      (l) =>
        `<tr><td>${esc(l.name)}${l.sku ? `<br><small>${esc(l.sku)}</small>` : ''}${
          l.options ? `<br><small>${esc(l.options)}</small>` : ''
        }</td><td class="n">${l.quantity}</td><td class="n">${esc(money(l.unitMinor))}</td><td class="n">${esc(
          money(l.totalMinor),
        )}</td></tr>`,
    )
    .join('');
  const totalRows: [string, number][] =
    doc.kind === 'INVOICE'
      ? [
          ['Subtotal', num('subtotalMinor')],
          ...(num('discountMinor') > 0
            ? ([['Discount', -num('discountMinor')]] as [string, number][])
            : []),
          ['Delivery', num('deliveryFeeMinor')],
          [t.taxInclusive ? 'Tax included' : 'Tax', num('taxMinor')],
          ['Total', num('totalMinor')],
        ]
      : [['Total', num('totalMinor')]];
  const totals = totalRows
    .map(([label, minor], i) => {
      const strong = i === totalRows.length - 1 ? ' class="strong"' : '';
      return `<tr${strong}><td>${esc(label)}</td><td class="n">${esc(money(minor))}</td></tr>`;
    })
    .join('');
  const buyer = [
    doc.buyer.name,
    doc.buyer.email,
    doc.buyer.phone,
    ...addressLines(doc.buyer.address),
  ]
    .map(esc)
    .join('<br>');
  const related =
    typeof t.relatedInvoice === 'string'
      ? `<p>Relates to invoice ${esc(t.relatedInvoice)}</p>`
      : '';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} ${esc(doc.number)}</title>
<style>
@page{size:A4;margin:18mm}
body{font:14px/1.5 system-ui,sans-serif;color:#1a1a1a;margin:0 auto;max-width:760px;padding:24px}
h1{font-size:22px;margin:0 0 4px}
.meta{display:flex;justify-content:space-between;gap:24px;margin:24px 0}
table{width:100%;border-collapse:collapse}
th,td{padding:8px 6px;border-bottom:1px solid #ddd;text-align:left;vertical-align:top}
.n{text-align:right;white-space:nowrap}
.totals{width:50%;margin-left:auto;margin-top:16px}
.strong td{font-weight:700;border-bottom:2px solid #1a1a1a}
small{color:#555}
</style></head><body>
<h1>${esc(title)}</h1>
<p>${esc(doc.number)} · ${esc(doc.issuedAt.slice(0, 10))} · Order ${esc(doc.orderNumber)}</p>
<div class="meta"><div><strong>${esc(doc.seller.legalName)}</strong><br>${esc(doc.seller.brandName)}<br>${esc(
    doc.seller.country,
  )}${doc.seller.taxRegistrationNumber ? `<br>Tax registration number: ${esc(doc.seller.taxRegistrationNumber)}` : ''}</div>
<div><strong>Billed to</strong><br>${buyer}</div></div>
${related}
<table><thead><tr><th>Item</th><th class="n">Qty</th><th class="n">Unit</th><th class="n">Amount</th></tr></thead><tbody>${rows}</tbody></table>
<table class="totals"><tbody>${totals}</tbody></table>
</body></html>`;
}
