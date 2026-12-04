import { Injectable } from '@nestjs/common';
import type { IssueDocumentInput } from '@matilda/validation';
import { ApiException } from '../../common/errors/api-exception';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { withScope } from '../../database/scope';
import { type AdminActor, notFound } from '../admin/admin-common';
import { BrandScopedAccess, type Tx } from '../admin/brand-access';
import { NotificationsService } from '../notifications/notifications.service';
import { canOnOrder, orderVisibility } from '../orders/order-scope';
import { type DocumentSnapshot, contentHash, renderDocumentHtml } from './document-render';

@Injectable()
export class DocumentsAccess extends BrandScopedAccess {}

type Kind = DocumentSnapshot['kind'];
const conflict = (message: string) => new ApiException(409, 'ORDER_STATE_CONFLICT', message);
const forbidden = () =>
  new ApiException(403, 'FORBIDDEN', 'You do not have permission to perform this action');

/** A localized name object as stored in snapshots: English first, else whatever exists. */
const textOf = (value: Prisma.JsonValue): string => {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const map = value as Record<string, unknown>;
    const en = map.en;
    if (typeof en === 'string') return en;
    const first = Object.values(map).find((v): v is string => typeof v === 'string');
    if (first) return first;
  }
  return '';
};

/** `message: Happy birthday, size: Large`, from the choices frozen on the order line. */
const optionsText = (options: Prisma.JsonValue): string | null => {
  if (!Array.isArray(options)) return null;
  const parts = options.flatMap((o) => {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return [];
    const item = o as Record<string, unknown>;
    const value = item.text ?? item.choiceKey;
    return typeof item.optionKey === 'string' && typeof value === 'string'
      ? [`${item.optionKey}: ${value}`]
      : [];
  });
  return parts.length > 0 ? parts.join(', ') : null;
};

const ORDER_FOR_DOCUMENT = {
  id: true,
  brandId: true,
  marketId: true,
  branchId: true,
  number: true,
  status: true,
  currentRevision: true,
  currencyCode: true,
  subtotalMinor: true,
  discountMinor: true,
  deliveryFeeMinor: true,
  taxMinor: true,
  taxInclusive: true,
  totalMinor: true,
  contactName: true,
  contactEmail: true,
  contactPhone: true,
  deliveryAddress: true,
  billingAddress: true,
  paymentMethod: true,
  lines: {
    orderBy: { position: 'asc' },
    select: {
      revision: true,
      name: true,
      sku: true,
      options: true,
      quantity: true,
      unitMinor: true,
      totalMinor: true,
    },
  },
  market: {
    select: {
      timezone: true,
      country: { select: { iso2: true } },
      brand: { select: { name: true, legalEntityName: true } },
    },
  },
} as const;
type OrderForDocument = Prisma.CustomerOrderGetPayload<{ select: typeof ORDER_FOR_DOCUMENT }>;

const asRecord = (value: Prisma.JsonValue | null): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

/**
 * Invoices, receipts and credit notes (Phase 6 step 6.9, D6-10). Every document is a frozen
 * snapshot of what the order, payment or refund looked like at issue: seller, buyer, lines and
 * totals, with a content hash, so nothing later changes it. Numbers come from the database counter
 * inside the issuing transaction, so a rolled-back issue leaves no gap. The page is printable
 * HTML for now (no PDF library is approved yet, D6-11). The seller shows the legal entity name;
 * until the tax registration number and address are supplied the document is not titled a tax
 * invoice.
 */
@Injectable()
export class DocumentsService {
  constructor(
    private readonly access: DocumentsAccess,
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  // ------------------------------------------------------------------ issuing (inside a transaction)

  /** The one invoice of an order; asking again returns it. */
  async issueInvoice(tx: Tx, brandId: string, orderId: string, staffId: string | null = null) {
    await this.lock(tx, orderId);
    const existing = await tx.orderDocument.findFirst({
      where: { brandId, orderId, kind: 'INVOICE' },
    });
    if (existing) return existing;
    const order = await this.loadOrder(tx, brandId, orderId);
    if (['DRAFT', 'PENDING_PAYMENT'].includes(order.status)) {
      throw conflict('An invoice is issued once the order is confirmed');
    }
    const lines = order.lines
      .filter((l) => l.revision === order.currentRevision)
      .map((l) => ({
        name: textOf(l.name),
        sku: l.sku,
        options: optionsText(l.options),
        quantity: l.quantity,
        unitMinor: l.unitMinor,
        totalMinor: l.totalMinor,
      }));
    return this.write(tx, order, 'INVOICE', null, staffId, lines, {
      currency: order.currencyCode,
      subtotalMinor: order.subtotalMinor,
      discountMinor: order.discountMinor,
      deliveryFeeMinor: order.deliveryFeeMinor,
      taxMinor: order.taxMinor,
      taxInclusive: order.taxInclusive,
      totalMinor: order.totalMinor,
    });
  }

  /** One receipt for one confirmed payment attempt; asking again returns it. */
  async issueReceipt(
    tx: Tx,
    brandId: string,
    orderId: string,
    attemptId: string,
    staffId: string | null = null,
  ) {
    await this.lock(tx, orderId);
    const existing = await tx.orderDocument.findFirst({
      where: {
        brandId,
        orderId,
        kind: 'RECEIPT',
        totals: { path: ['attemptId'], equals: attemptId },
      },
    });
    if (existing) return existing;
    const attempt = await tx.paymentAttempt.findFirst({
      where: { id: attemptId, brandId, payment: { orderId }, status: 'SUCCEEDED' },
      select: { id: true, amountMinor: true, providerReference: true, verifiedAt: true },
    });
    if (!attempt) throw conflict('That payment was not received');
    const order = await this.loadOrder(tx, brandId, orderId);
    return this.write(
      tx,
      order,
      'RECEIPT',
      null,
      staffId,
      [
        {
          name: `Payment received${order.paymentMethod ? ` (${order.paymentMethod})` : ''}`,
          sku: null,
          options: attempt.providerReference ? `Reference ${attempt.providerReference}` : null,
          quantity: 1,
          unitMinor: attempt.amountMinor,
          totalMinor: attempt.amountMinor,
        },
      ],
      { currency: order.currencyCode, totalMinor: attempt.amountMinor, attemptId },
    );
  }

  /** One credit note for one completed refund; asking again returns it. */
  async issueCreditNote(
    tx: Tx,
    brandId: string,
    orderId: string,
    refundId: string,
    staffId: string | null = null,
  ) {
    await this.lock(tx, orderId);
    const existing = await tx.orderDocument.findFirst({
      where: { brandId, orderId, kind: 'CREDIT_NOTE', refundId },
    });
    if (existing) return existing;
    const refund = await tx.refund.findFirst({
      where: { id: refundId, brandId, orderId, status: 'COMPLETED' },
      select: { id: true, amountMinor: true, reason: true },
    });
    if (!refund) throw conflict('A credit note needs a completed refund of this order');
    const order = await this.loadOrder(tx, brandId, orderId);
    const invoice = await tx.orderDocument.findFirst({
      where: { brandId, orderId, kind: 'INVOICE' },
      select: { number: true },
    });
    return this.write(
      tx,
      order,
      'CREDIT_NOTE',
      refundId,
      staffId,
      [
        {
          name: 'Refund',
          sku: null,
          options: null,
          quantity: 1,
          unitMinor: refund.amountMinor,
          totalMinor: refund.amountMinor,
        },
      ],
      {
        currency: order.currencyCode,
        totalMinor: refund.amountMinor,
        refundId,
        relatedInvoice: invoice?.number ?? null,
      },
    );
  }

  private async write(
    tx: Tx,
    order: OrderForDocument,
    kind: Kind,
    refundId: string | null,
    staffId: string | null,
    lines: DocumentSnapshot['lines'],
    totals: DocumentSnapshot['totals'],
  ) {
    const number = await this.nextNumber(tx, order, kind);
    const seller = {
      legalName: order.market.brand.legalEntityName ?? order.market.brand.name,
      brandName: order.market.brand.name,
      country: order.market.country.iso2,
      taxRegistrationNumber: null,
    };
    const buyer = {
      name: order.contactName,
      email: order.contactEmail,
      phone: order.contactPhone,
      address: asRecord(order.billingAddress ?? order.deliveryAddress),
    };
    const base = {
      kind,
      number,
      currency: order.currencyCode,
      seller,
      buyer,
      orderNumber: order.number,
      lines,
      totals,
    };
    return tx.orderDocument.create({
      data: {
        brandId: order.brandId,
        marketId: order.marketId,
        orderId: order.id,
        refundId,
        kind,
        number,
        year: this.yearOf(order.market.timezone),
        language: 'en',
        currencyCode: order.currencyCode,
        totals,
        lines,
        seller,
        // A plain JSON copy of what the snapshot holds.
        buyer: JSON.parse(JSON.stringify({ ...buyer, orderNumber: order.number })),
        contentHash: contentHash(base),
        issuedByStaffId: staffId,
      },
    });
  }

  private yearOf(timezone: string): number {
    return Number(new Date().toLocaleString('en', { timeZone: timezone, year: 'numeric' }));
  }

  private async nextNumber(tx: Tx, order: OrderForDocument, kind: Kind): Promise<string> {
    const year = this.yearOf(order.market.timezone);
    const [row] = await tx.$queryRaw<{ number: string }[]>`
      SELECT ordermgmt_issue_document_number(${order.brandId}::uuid, ${order.marketId}::uuid, ${kind}::"DocumentKind", ${year}::integer) AS number`;
    if (!row) throw new Error('No document number was issued');
    return row.number;
  }

  private lock(tx: Tx, orderId: string) {
    return tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`order:${orderId}`}))`;
  }

  private async loadOrder(tx: Tx, brandId: string, orderId: string): Promise<OrderForDocument> {
    const order = await tx.customerOrder.findFirst({
      where: { id: orderId, brandId },
      select: ORDER_FOR_DOCUMENT,
    });
    if (!order) throw notFound('Order');
    return order;
  }

  // ------------------------------------------------------------------ staff

  list(actor: AdminActor, brandId: string, query: { orderId?: string; kind?: Kind }) {
    return this.access.runReaching(actor, brandId, ['documents.view'], async (tx) => {
      const rows = await tx.orderDocument.findMany({
        where: {
          brandId,
          ...(query.orderId ? { orderId: query.orderId } : {}),
          ...(query.kind ? { kind: query.kind } : {}),
          order: orderVisibility(actor, brandId, 'documents.view'),
        },
        orderBy: { issuedAt: 'desc' },
        take: 200,
        include: { order: { select: { number: true } } },
      });
      return {
        items: rows.map((d) => ({
          id: d.id,
          kind: d.kind,
          number: d.number,
          orderId: d.orderId,
          orderNumber: d.order.number,
          currency: d.currencyCode,
          totalMinor:
            d.totals && typeof d.totals === 'object' && !Array.isArray(d.totals)
              ? ((d.totals as Record<string, unknown>).totalMinor ?? null)
              : null,
          issuedAt: d.issuedAt.toISOString(),
        })),
      };
    });
  }

  get(actor: AdminActor, brandId: string, documentId: string) {
    return this.access.runReaching(actor, brandId, ['documents.view'], async (tx) => {
      const doc = await this.visible(tx, actor, brandId, documentId);
      return { ...this.snapshot(doc), id: doc.id, contentHash: doc.contentHash };
    });
  }

  /** The printable page. */
  print(actor: AdminActor, brandId: string, documentId: string) {
    return this.access.runReaching(actor, brandId, ['documents.view'], async (tx) => {
      return renderDocumentHtml(this.snapshot(await this.visible(tx, actor, brandId, documentId)));
    });
  }

  /** Staff issue a document on request (an invoice is also issued when an order is confirmed). */
  issue(actor: AdminActor, brandId: string, orderId: string, input: IssueDocumentInput) {
    return this.access.runReaching(actor, brandId, ['documents.issue'], async (tx) => {
      const order = await tx.customerOrder.findFirst({
        where: { id: orderId, brandId },
        select: { id: true, brandId: true, marketId: true, branchId: true },
      });
      if (!order) throw notFound('Order');
      if (!canOnOrder(actor, 'documents.issue', order)) {
        throw canOnOrder(actor, 'documents.view', order) ? forbidden() : notFound('Order');
      }
      const doc =
        input.kind === 'INVOICE'
          ? await this.issueInvoice(tx, brandId, orderId, actor.staffId)
          : input.kind === 'RECEIPT'
            ? await this.issueReceipt(
                tx,
                brandId,
                orderId,
                this.required(input.paymentAttemptId, 'paymentAttemptId'),
                actor.staffId,
              )
            : await this.issueCreditNote(
                tx,
                brandId,
                orderId,
                this.required(input.refundId, 'refundId'),
                actor.staffId,
              );
      await this.notifications.publish(tx, {
        brandId,
        orderId,
        event: 'DOCUMENT_ISSUED',
        key: doc.id,
      });
      await this.access.recordFor(tx, actor, {
        brandId,
        marketId: order.marketId,
        branchId: order.branchId,
        action: 'document.issue',
        targetType: 'order_document',
        targetId: doc.id,
        after: { kind: doc.kind, number: doc.number },
      });
      return {
        id: doc.id,
        kind: doc.kind,
        number: doc.number,
        issuedAt: doc.issuedAt.toISOString(),
      };
    });
  }

  private required(value: string | undefined, field: string): string {
    if (!value) {
      throw new ApiException(422, 'VALIDATION_FAILED', 'This document needs more information', [
        { path: field, message: 'Required for this kind of document' },
      ]);
    }
    return value;
  }

  private async visible(tx: Tx, actor: AdminActor, brandId: string, documentId: string) {
    const doc = await tx.orderDocument.findFirst({
      where: {
        id: documentId,
        brandId,
        order: orderVisibility(actor, brandId, 'documents.view'),
      },
    });
    if (!doc) throw notFound('Document');
    return doc;
  }

  private snapshot(doc: {
    kind: Kind;
    number: string;
    issuedAt: Date;
    currencyCode: string;
    seller: Prisma.JsonValue;
    buyer: Prisma.JsonValue;
    lines: Prisma.JsonValue;
    totals: Prisma.JsonValue;
  }): DocumentSnapshot {
    const buyer = asRecord(doc.buyer) ?? {};
    const seller = asRecord(doc.seller) ?? {};
    const text = (v: unknown): string => (typeof v === 'string' ? v : '');
    return {
      kind: doc.kind,
      number: doc.number,
      issuedAt: doc.issuedAt.toISOString(),
      currency: doc.currencyCode,
      seller: {
        legalName: text(seller.legalName),
        brandName: text(seller.brandName),
        country: text(seller.country),
        taxRegistrationNumber:
          typeof seller.taxRegistrationNumber === 'string' ? seller.taxRegistrationNumber : null,
      },
      buyer: {
        name: text(buyer.name),
        email: text(buyer.email),
        phone: text(buyer.phone),
        address: asRecord((buyer.address ?? null) as Prisma.JsonValue),
      },
      orderNumber: text(buyer.orderNumber),
      lines: Array.isArray(doc.lines) ? (doc.lines as unknown as DocumentSnapshot['lines']) : [],
      totals: (asRecord(doc.totals) ?? {}) as DocumentSnapshot['totals'],
    };
  }

  // ------------------------------------------------------------------ customer

  /** The documents of one of the customer's own orders. */
  forCustomer(brandId: string, customerId: string, orderId: string) {
    return withScope(this.prisma.client, { brandIds: [brandId] }, async (tx) => {
      const rows = await tx.orderDocument.findMany({
        where: { brandId, orderId, order: { customerId, brandId } },
        orderBy: { issuedAt: 'asc' },
        select: { id: true, kind: true, number: true, issuedAt: true },
      });
      return {
        items: rows.map((d) => ({
          id: d.id,
          kind: d.kind,
          number: d.number,
          issuedAt: d.issuedAt.toISOString(),
        })),
      };
    });
  }

  printForCustomer(brandId: string, customerId: string, orderId: string, documentId: string) {
    return withScope(this.prisma.client, { brandIds: [brandId] }, async (tx) => {
      const doc = await tx.orderDocument.findFirst({
        where: { id: documentId, brandId, orderId, order: { customerId, brandId } },
      });
      if (!doc) throw notFound('Document');
      return renderDocumentHtml(this.snapshot(doc));
    });
  }
}
