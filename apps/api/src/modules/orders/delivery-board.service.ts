import { Injectable } from '@nestjs/common';
import { z } from '@matilda/validation';
import { deliveryAssignmentStatusSchema } from '@matilda/validation';
import type { Prisma } from '../../generated/prisma/client';
import type { AdminActor } from '../admin/admin-common';
import { orderVisibility } from './order-scope';
import { OrdersAccess } from './orders.service';

export const deliveryBoardQuery = z.object({
  branchId: z.uuid().optional(),
  date: z.iso.date().optional(),
  status: deliveryAssignmentStatusSchema.optional(),
  riderStaffId: z.uuid().optional(),
});
export type DeliveryBoardQuery = z.infer<typeof deliveryBoardQuery>;

/** What a rider needs to hand the goods over, plus the cash to collect on delivery. */
const ASSIGNMENT_VIEW = {
  id: true,
  attempt: true,
  status: true,
  riderStaffId: true,
  assignedAt: true,
  outForDeliveryAt: true,
  finishedAt: true,
  failureReason: true,
  proofNote: true,
  order: {
    select: {
      id: true,
      number: true,
      status: true,
      fulfillmentStatus: true,
      branchId: true,
      deliveryDate: true,
      slotStart: true,
      slotEnd: true,
      recipientName: true,
      recipientPhone: true,
      deliveryAddress: true,
      instructions: true,
      paymentStatus: true,
      totalMinor: true,
      currencyCode: true,
    },
  },
} as const;

type AssignmentRow = Prisma.DeliveryAssignmentGetPayload<{ select: typeof ASSIGNMENT_VIEW }>;

/**
 * Delivery reads for dispatch and for riders (Phase 6 step 6.7, D6-07): the dispatcher board of a
 * branch and a rider's own list. A rider sees only their own trips, with the recipient and address
 * they need, and the amount to collect when the order is cash on delivery.
 */
@Injectable()
export class DeliveryBoardService {
  constructor(private readonly access: OrdersAccess) {}

  board(actor: AdminActor, brandId: string, query: DeliveryBoardQuery) {
    return this.access.runReaching(actor, brandId, ['delivery.view'], async (tx) => {
      const rows = await tx.deliveryAssignment.findMany({
        where: {
          brandId,
          order: {
            ...orderVisibility(actor, brandId, 'delivery.view'),
            ...(query.date ? { deliveryDate: new Date(`${query.date}T00:00:00Z`) } : {}),
          },
          ...(query.branchId ? { branchId: query.branchId } : {}),
          ...(query.status ? { status: query.status } : { status: { not: 'CANCELLED' } }),
          ...(query.riderStaffId ? { riderStaffId: query.riderStaffId } : {}),
        },
        orderBy: [{ order: { deliveryDate: 'asc' } }, { order: { slotStart: 'asc' } }],
        take: 500,
        select: ASSIGNMENT_VIEW,
      });
      return { items: rows.map((r) => this.view(r)) };
    });
  }

  /** The caller's own open trips, in the order they are due. */
  mine(actor: AdminActor, brandId: string) {
    return this.access.runReaching(actor, brandId, ['delivery.update'], async (tx) => {
      const rows = await tx.deliveryAssignment.findMany({
        where: {
          brandId,
          riderStaffId: actor.staffId,
          status: { in: ['ASSIGNED', 'OUT_FOR_DELIVERY'] },
          order: orderVisibility(actor, brandId, 'delivery.update'),
        },
        orderBy: [{ order: { deliveryDate: 'asc' } }, { order: { slotStart: 'asc' } }],
        take: 200,
        select: ASSIGNMENT_VIEW,
      });
      return { items: rows.map((r) => this.view(r)) };
    });
  }

  private view(r: AssignmentRow) {
    const time = (t: Date | null) => (t ? t.toISOString().slice(11, 16) : null);
    const o = r.order;
    return {
      id: r.id,
      attempt: r.attempt,
      status: r.status,
      riderStaffId: r.riderStaffId,
      assignedAt: r.assignedAt.toISOString(),
      outForDeliveryAt: r.outForDeliveryAt?.toISOString() ?? null,
      finishedAt: r.finishedAt?.toISOString() ?? null,
      failureReason: r.failureReason,
      proofNote: r.proofNote,
      order: {
        id: o.id,
        number: o.number,
        status: o.status,
        fulfillmentStatus: o.fulfillmentStatus,
        branchId: o.branchId,
        deliveryDate: o.deliveryDate?.toISOString().slice(0, 10) ?? null,
        slotStart: time(o.slotStart),
        slotEnd: time(o.slotEnd),
        recipientName: o.recipientName,
        recipientPhone: o.recipientPhone,
        address: o.deliveryAddress,
        instructions: o.instructions,
        collect:
          o.paymentStatus === 'COD_PENDING'
            ? { amountMinor: o.totalMinor, currency: o.currencyCode }
            : null,
      },
    };
  }
}
