import { Injectable } from '@nestjs/common';
import type { CustomerNoteInput, StaffCustomerUpdateInput } from '@matilda/validation';
import type { Prisma } from '../../generated/prisma/client';
import { type AdminActor, notFound } from '../admin/admin-common';
import { BrandScopedAccess } from '../admin/brand-access';
import { orderVisibility } from '../orders/order-scope';

@Injectable()
export class CustomersAccess extends BrandScopedAccess {}

export interface CustomerListQuery {
  q?: string;
  status?: 'ACTIVE' | 'SUSPENDED' | 'DELETION_REQUESTED';
  page: number;
  limit: number;
}

const iso = (d: Date | null): string | null => d?.toISOString() ?? null;

/**
 * Customers for staff (Phase 6 step 6.11). Customers belong to the brand, so reading needs
 * `customers.view` over the whole brand; the orders shown on a profile are only those the staff
 * member may see by `orders.view` in their own market and branch. Password hashes, sessions and
 * tokens are never selected. Editing is limited to name, phone and language and is audited by field
 * name only; the email is the customer's identity and is changed only by the customer.
 */
@Injectable()
export class CustomersService {
  constructor(private readonly access: CustomersAccess) {}

  list(actor: AdminActor, brandId: string, query: CustomerListQuery) {
    return this.access.run(actor, brandId, 'customers.view', async (tx) => {
      const where: Prisma.CustomerWhereInput = {
        brandId,
        ...(query.status ? { status: query.status } : {}),
        ...(query.q
          ? {
              OR: [
                { email: { contains: query.q.toLowerCase() } },
                { fullName: { contains: query.q, mode: 'insensitive' } },
                { phone: { contains: query.q } },
              ],
            }
          : {}),
      };
      const [rows, total] = await Promise.all([
        tx.customer.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (query.page - 1) * query.limit,
          take: query.limit,
          select: {
            id: true,
            email: true,
            emailVerifiedAt: true,
            fullName: true,
            phone: true,
            status: true,
            createdAt: true,
            lastLoginAt: true,
          },
        }),
        tx.customer.count({ where }),
      ]);
      const stats = await tx.customerOrder.groupBy({
        by: ['customerId'],
        where: {
          brandId,
          customerId: { in: rows.map((r) => r.id) },
          status: { notIn: ['DRAFT', 'CANCELLED'] },
        },
        _count: { _all: true },
        _max: { placedAt: true },
      });
      const byCustomer = new Map(stats.map((s) => [s.customerId, s]));
      return {
        items: rows.map((c) => ({
          id: c.id,
          email: c.email,
          emailVerified: c.emailVerifiedAt !== null,
          fullName: c.fullName,
          phone: c.phone,
          status: c.status,
          createdAt: c.createdAt.toISOString(),
          lastLoginAt: iso(c.lastLoginAt),
          orderCount: byCustomer.get(c.id)?._count._all ?? 0,
          lastOrderAt: iso(byCustomer.get(c.id)?._max.placedAt ?? null),
        })),
        total,
        page: query.page,
        limit: query.limit,
      };
    });
  }

  get(actor: AdminActor, brandId: string, customerId: string) {
    return this.access.run(actor, brandId, 'customers.view', async (tx) => {
      const c = await tx.customer.findFirst({
        where: { id: customerId, brandId },
        select: {
          id: true,
          email: true,
          emailVerifiedAt: true,
          fullName: true,
          phone: true,
          preferredLanguage: true,
          status: true,
          marketingConsent: true,
          marketingConsentAt: true,
          marketingConsentSource: true,
          deletionRequestedAt: true,
          lastLoginAt: true,
          createdAt: true,
          notificationPrefs: { select: { channel: true, enabled: true } },
          notes: { orderBy: { createdAt: 'desc' }, take: 50 },
        },
      });
      if (!c) throw notFound('Customer');
      const orders = await tx.customerOrder.findMany({
        where: {
          AND: [orderVisibility(actor, brandId, 'orders.view')],
          brandId,
          customerId,
          status: { not: 'DRAFT' },
        },
        orderBy: [{ placedAt: 'desc' }, { id: 'desc' }],
        take: 50,
        select: {
          id: true,
          number: true,
          status: true,
          paymentStatus: true,
          fulfillmentStatus: true,
          totalMinor: true,
          currencyCode: true,
          placedAt: true,
        },
      });
      return {
        id: c.id,
        email: c.email,
        emailVerified: c.emailVerifiedAt !== null,
        fullName: c.fullName,
        phone: c.phone,
        preferredLanguage: c.preferredLanguage,
        status: c.status,
        marketing: {
          consent: c.marketingConsent,
          at: iso(c.marketingConsentAt),
          source: c.marketingConsentSource,
        },
        deletionRequestedAt: iso(c.deletionRequestedAt),
        lastLoginAt: iso(c.lastLoginAt),
        createdAt: c.createdAt.toISOString(),
        notificationPreferences: c.notificationPrefs,
        notes: c.notes.map((n) => ({
          id: n.id,
          staffId: n.staffId,
          body: n.body,
          at: n.createdAt.toISOString(),
        })),
        orders: orders.map((o) => ({
          id: o.id,
          number: o.number,
          status: o.status,
          paymentStatus: o.paymentStatus,
          fulfillmentStatus: o.fulfillmentStatus,
          totalMinor: o.totalMinor,
          currency: o.currencyCode,
          placedAt: o.placedAt.toISOString(),
        })),
      };
    });
  }

  update(actor: AdminActor, brandId: string, customerId: string, input: StaffCustomerUpdateInput) {
    return this.access.run(actor, brandId, 'customers.edit', async (tx) => {
      const before = await tx.customer.findFirst({
        where: { id: customerId, brandId },
        select: { id: true, status: true },
      });
      if (!before) throw notFound('Customer');
      const updated = await tx.customer.update({
        where: { id: customerId },
        data: input,
        select: { id: true, fullName: true, phone: true, preferredLanguage: true },
      });
      await this.access.record(
        tx,
        actor,
        brandId,
        'customer.update',
        'customer',
        customerId,
        undefined,
        {
          fields: Object.keys(input),
        },
      );
      return updated;
    });
  }

  addNote(actor: AdminActor, brandId: string, customerId: string, input: CustomerNoteInput) {
    return this.access.run(actor, brandId, 'customers.notes', async (tx) => {
      const customer = await tx.customer.findFirst({
        where: { id: customerId, brandId },
        select: { id: true },
      });
      if (!customer) throw notFound('Customer');
      const note = await tx.customerNote.create({
        data: { brandId, customerId, staffId: actor.staffId, body: input.body },
      });
      await this.access.record(
        tx,
        actor,
        brandId,
        'customer.note_added',
        'customer',
        customerId,
        undefined,
        {
          noteId: note.id,
        },
      );
      return {
        id: note.id,
        staffId: note.staffId,
        body: note.body,
        at: note.createdAt.toISOString(),
      };
    });
  }
}
