import { Injectable } from '@nestjs/common';
import {
  type AmendOrderInput,
  type AssignBranchInput,
  type CancelOrderInput,
  type AssignRiderInput,
  type DeliveryUpdateInput,
  type FulfillmentStatus,
  type OrderNoteInput,
  type OrderReasonInput,
  type PickupUpdateInput,
  cashCollectedError,
  deliveryAssignmentMachine,
  orderMachine,
} from '@matilda/validation';
import type { Prisma } from '../../generated/prisma/client';
import { ApiException } from '../../common/errors/api-exception';
import { type AdminActor, notFound } from '../admin/admin-common';
import type { Tx } from '../admin/brand-access';
import { AuthorizationService } from '../iam/authorization/authorization.service';
import { can } from '../iam/authorization/scope';
import { ReservationsService } from '../inventory/reservations.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ProductionService } from '../production/production.service';
import { giveBackPromotionUsage } from './promotion-usage';
import { OrdersAccess } from './orders.service';
import { canOnOrder } from './order-scope';

const conflict = (message: string) => new ApiException(409, 'ORDER_STATE_CONFLICT', message);
const forbidden = () =>
  new ApiException(403, 'FORBIDDEN', 'You do not have permission to perform this action');

/** The order fields a management action needs. */
interface LoadedOrder {
  id: string;
  brandId: string;
  marketId: string;
  branchId: string | null;
  number: string;
  status:
    | 'DRAFT'
    | 'PENDING_PAYMENT'
    | 'CONFIRMED'
    | 'IN_PROGRESS'
    | 'COMPLETED'
    | 'ON_HOLD'
    | 'CANCELLED';
  fulfillmentStatus: FulfillmentStatus;
  productionStartedAt: Date | null;
}

/** Fulfillment state an order takes when its delivery assignment moves (D6-07). */
const FULFILLMENT_OF = {
  OUT_FOR_DELIVERY: 'OUT_FOR_DELIVERY',
  DELIVERED: 'DELIVERED',
  FAILED: 'FAILED_DELIVERY',
  CANCELLED: 'UNASSIGNED',
} as const satisfies Record<DeliveryUpdateInput['status'], FulfillmentStatus>;

/** The message a delivery step sends the customer. */
const DELIVERY_EVENT = {
  OUT_FOR_DELIVERY: 'OUT_FOR_DELIVERY',
  DELIVERED: 'ORDER_DELIVERED',
  FAILED: 'DELIVERY_FAILED',
} as const;

/**
 * Staff actions on a placed order (Phase 6 step 6.3, docs/PHASE-6-PLAN.md): notes, the combined
 * timeline, hold and resume, branch assignment, and the rider and delivery assignment. Every call
 * checks the permission over the order's own market and branch (not only the brand), writes the
 * timeline entry and the audit row in the same transaction, and leaves the state machines to the
 * database triggers as a second line of defence. Editing, cancelling and production come in later
 * steps.
 */
@Injectable()
export class OrderManagementService {
  constructor(
    private readonly access: OrdersAccess,
    private readonly authorization: AuthorizationService,
    private readonly reservations: ReservationsService,
    private readonly production: ProductionService,
    private readonly notifications: NotificationsService,
  ) {}

  // ------------------------------------------------------------------ notes and timeline

  addNote(actor: AdminActor, brandId: string, orderId: string, input: OrderNoteInput) {
    return this.access.runReaching(actor, brandId, ['orders.edit'], async (tx) => {
      const order = await this.load(tx, actor, brandId, orderId, 'orders.edit');
      this.assertPlaced(order);
      const note = await tx.orderNote.create({
        data: {
          brandId,
          orderId,
          staffId: actor.staffId,
          body: input.body,
          internal: input.internal,
        },
      });
      await tx.orderActivity.create({
        data: {
          brandId,
          orderId,
          kind: 'NOTE',
          refType: 'order_note',
          refId: note.id,
          actorStaffId: actor.staffId,
          detail: { internal: input.internal },
        },
      });
      await this.access.recordFor(tx, actor, {
        brandId,
        marketId: order.marketId,
        branchId: order.branchId,
        action: 'order.note_added',
        targetType: 'order',
        targetId: orderId,
        after: { noteId: note.id, internal: input.internal },
      });
      return {
        id: note.id,
        staffId: note.staffId,
        body: note.body,
        internal: note.internal,
        at: note.createdAt.toISOString(),
      };
    });
  }

  /** Status changes and staff actions of one order, oldest first. */
  timeline(actor: AdminActor, brandId: string, orderId: string) {
    return this.access.runReaching(actor, brandId, ['orders.view'], async (tx) => {
      const order = await this.load(tx, actor, brandId, orderId, 'orders.view');
      const [history, activity] = await Promise.all([
        tx.orderStatusHistory.findMany({
          where: { orderId: order.id },
          orderBy: { createdAt: 'asc' },
          take: 500,
        }),
        tx.orderActivity.findMany({
          where: { orderId: order.id },
          orderBy: { createdAt: 'asc' },
          take: 500,
        }),
      ]);
      const entries = [
        ...history.map((h) => ({
          at: h.createdAt,
          type: 'STATUS' as const,
          dimension: h.dimension,
          from: h.fromStatus,
          to: h.toStatus,
          reason: h.reason,
          actorStaffId: h.actorStaffId,
          actorCustomerId: h.actorCustomerId,
          detail: null as unknown,
        })),
        ...activity.map((a) => ({
          at: a.createdAt,
          type: a.kind,
          dimension: null as string | null,
          from: a.fromStatus,
          to: a.toStatus,
          reason: null as string | null,
          actorStaffId: a.actorStaffId,
          actorCustomerId: a.actorCustomerId,
          detail: a.detail as unknown,
        })),
      ].sort((a, b) => a.at.getTime() - b.at.getTime());
      return { entries: entries.map((e) => ({ ...e, at: e.at.toISOString() })) };
    });
  }

  // ------------------------------------------------------------------ hold and resume

  hold(actor: AdminActor, brandId: string, orderId: string, input: OrderReasonInput) {
    return this.access.runReaching(actor, brandId, ['orders.edit'], async (tx) => {
      const order = await this.load(tx, actor, brandId, orderId, 'orders.edit');
      if (!orderMachine.can(order.status, 'ON_HOLD')) {
        throw conflict(`An order that is ${order.status.toLowerCase()} cannot be put on hold`);
      }
      return this.moveOrder(tx, actor, order, 'ON_HOLD', input.reason, 'order.hold');
    });
  }

  resume(actor: AdminActor, brandId: string, orderId: string, input: OrderReasonInput) {
    return this.access.runReaching(actor, brandId, ['orders.edit'], async (tx) => {
      const order = await this.load(tx, actor, brandId, orderId, 'orders.edit');
      if (order.status !== 'ON_HOLD') throw conflict('Only an order on hold can be resumed');
      const target = order.productionStartedAt ? 'IN_PROGRESS' : 'CONFIRMED';
      return this.moveOrder(tx, actor, order, target, input.reason, 'order.resume');
    });
  }

  private async moveOrder(
    tx: Tx,
    actor: AdminActor,
    order: LoadedOrder,
    target: 'ON_HOLD' | 'CONFIRMED' | 'IN_PROGRESS',
    reason: string,
    action: string,
  ) {
    await this.setActor(tx, actor, reason);
    await tx.customerOrder.update({ where: { id: order.id }, data: { status: target } });
    await this.access.recordFor(tx, actor, {
      brandId: order.brandId,
      marketId: order.marketId,
      branchId: order.branchId,
      action,
      targetType: 'order',
      targetId: order.id,
      before: { status: order.status },
      after: { status: target, reason },
    });
    return { id: order.id, status: target };
  }

  // ------------------------------------------------------------------ branch and rider

  /**
   * Gives an order that has no branch yet (a manual order, step 6.4) its fulfilling branch. An
   * order with a branch keeps it: stock and the delivery slot are held there, so a move is an
   * amendment (step 6.5), not an assignment.
   */
  assignBranch(actor: AdminActor, brandId: string, orderId: string, input: AssignBranchInput) {
    return this.access.runReaching(actor, brandId, ['orders.assign'], async (tx) => {
      const order = await this.load(tx, actor, brandId, orderId, 'orders.assign');
      this.assertPlaced(order);
      if (order.branchId) throw conflict('This order already has a branch');
      if (['COMPLETED', 'CANCELLED'].includes(order.status)) {
        throw conflict('This order is closed');
      }
      if (!canOnOrder(actor, 'orders.assign', { ...order, branchId: input.branchId })) {
        throw forbidden();
      }
      const serves = await tx.branchMarket.findFirst({
        where: {
          branchId: input.branchId,
          marketId: order.marketId,
          status: 'ACTIVE',
          branch: { status: 'ACTIVE' },
        },
        select: { branchId: true },
      });
      if (!serves) throw conflict('That branch does not serve the market of this order');
      await tx.customerOrder.update({
        where: { id: orderId },
        data: { branchId: input.branchId },
      });
      await this.production.planOrder(tx, brandId, orderId);
      await tx.orderActivity.create({
        data: {
          brandId,
          orderId,
          kind: 'ASSIGNMENT',
          refType: 'branch',
          refId: input.branchId,
          actorStaffId: actor.staffId,
          detail: { reason: input.reason ?? null },
        },
      });
      await this.access.recordFor(tx, actor, {
        brandId,
        marketId: order.marketId,
        branchId: input.branchId,
        action: 'order.assign_branch',
        targetType: 'order',
        targetId: orderId,
        before: { branchId: null },
        after: { branchId: input.branchId, reason: input.reason },
      });
      return { id: orderId, branchId: input.branchId };
    });
  }

  /**
   * Assigns a rider to deliver the order: a new attempt, or a change of rider while the
   * assignment has not left yet. The rider must be an active staff member who may update
   * deliveries at the order's branch.
   */
  assignRider(actor: AdminActor, brandId: string, orderId: string, input: AssignRiderInput) {
    return this.access.runReaching(actor, brandId, ['delivery.assign'], async (tx) => {
      const order = await this.load(tx, actor, brandId, orderId, 'delivery.assign');
      if (!order.branchId) throw conflict('Assign a branch to this order first');
      if (!['CONFIRMED', 'IN_PROGRESS'].includes(order.status)) {
        throw conflict(`An order that is ${order.status.toLowerCase()} cannot be assigned`);
      }
      await this.assertRider(tx, input.riderStaffId, order);

      const assignments = await tx.deliveryAssignment.findMany({
        where: { orderId },
        orderBy: { attempt: 'desc' },
      });
      const open = assignments.find(
        (a) => a.status === 'ASSIGNED' || a.status === 'OUT_FOR_DELIVERY',
      );
      let assignmentId: string;
      let attempt: number;
      if (open) {
        if (open.status !== 'ASSIGNED') throw conflict('This delivery is already out for delivery');
        if (open.riderStaffId === input.riderStaffId)
          throw conflict('That rider is already assigned');
        await tx.deliveryAssignment.update({
          where: { id: open.id },
          data: { riderStaffId: input.riderStaffId, assignedByStaffId: actor.staffId },
        });
        assignmentId = open.id;
        attempt = open.attempt;
      } else {
        attempt = (assignments[0]?.attempt ?? 0) + 1;
        const created = await tx.deliveryAssignment.create({
          data: {
            brandId,
            orderId,
            branchId: order.branchId,
            attempt,
            riderStaffId: input.riderStaffId,
            assignedByStaffId: actor.staffId,
          },
        });
        assignmentId = created.id;
        await this.setActor(tx, actor, `Rider assigned, attempt ${attempt}`);
        await this.moveFulfillment(tx, order, 'ASSIGNED');
      }
      await tx.orderActivity.create({
        data: {
          brandId,
          orderId,
          kind: 'ASSIGNMENT',
          refType: 'delivery_assignment',
          refId: assignmentId,
          actorStaffId: actor.staffId,
          detail: { riderStaffId: input.riderStaffId, attempt },
        },
      });
      await this.access.recordFor(tx, actor, {
        brandId,
        marketId: order.marketId,
        branchId: order.branchId,
        action: open ? 'order.change_rider' : 'order.assign_rider',
        targetType: 'order',
        targetId: orderId,
        before: open ? { riderStaffId: open.riderStaffId } : undefined,
        after: { riderStaffId: input.riderStaffId, attempt },
      });
      return { id: assignmentId, attempt, riderStaffId: input.riderStaffId, status: 'ASSIGNED' };
    });
  }

  /** Cash still owed on a cash on delivery order, or null when there is nothing to collect. */
  private async cashDue(tx: Tx, brandId: string, orderId: string) {
    const payment = await tx.payment.findFirst({
      where: {
        orderId,
        brandId,
        provider: 'COD',
        status: { in: ['COD_PENDING', 'PARTIALLY_PAID'] },
      },
      select: { amountMinor: true, paidMinor: true, currencyCode: true },
    });
    const owed = payment ? payment.amountMinor - payment.paidMinor : 0;
    return payment && owed > 0 ? { amountMinor: owed, currencyCode: payment.currencyCode } : null;
  }

  /**
   * The rider (or a dispatcher) moves the assignment: out for delivery, delivered, failed with a
   * reason, or cancelled before it leaves. The order's fulfillment status follows, and a delivered
   * order that is in progress is completed.
   */
  updateDelivery(
    actor: AdminActor,
    brandId: string,
    orderId: string,
    assignmentId: string,
    input: DeliveryUpdateInput,
  ) {
    return this.access.runReaching(
      actor,
      brandId,
      ['delivery.update', 'delivery.assign'],
      async (tx) => {
        const order = await this.load(
          tx,
          actor,
          brandId,
          orderId,
          'delivery.update',
          'delivery.assign',
        );
        const assignment = await tx.deliveryAssignment.findFirst({
          where: { id: assignmentId, orderId },
        });
        if (!assignment) throw notFound('Delivery assignment');
        const dispatcher = canOnOrder(actor, 'delivery.assign', order);
        const ownRider =
          assignment.riderStaffId === actor.staffId && canOnOrder(actor, 'delivery.update', order);
        // Cancelling (taking the rider off) is a dispatcher action; the rider moves their own trip.
        if (!(dispatcher || (ownRider && input.status !== 'CANCELLED'))) throw forbidden();
        if (input.status === 'OUT_FOR_DELIVERY') await this.assertProductionReady(tx, orderId);
        if (!deliveryAssignmentMachine.can(assignment.status, input.status)) {
          throw conflict(
            `A delivery that is ${assignment.status.toLowerCase().replace(/_/g, ' ')} cannot become ${input.status.toLowerCase().replace(/_/g, ' ')}`,
          );
        }
        // Finishing a cash on delivery trip: the rider says what they took at the door (D9-05).
        const due = input.status === 'DELIVERED' ? await this.cashDue(tx, brandId, orderId) : null;
        if (due) {
          if (!input.cash) {
            throw new ApiException(422, 'VALIDATION_FAILED', 'Enter the cash you collected', [
              { path: 'cash.amountMinor', message: `Cash due is ${due.amountMinor} (minor units)` },
            ]);
          }
          if (input.cash.amountMinor > due.amountMinor) {
            throw new ApiException(422, 'VALIDATION_FAILED', 'That is more than the order owes', [
              { path: 'cash.amountMinor', message: `At most ${due.amountMinor} (minor units)` },
            ]);
          }
          const why = cashCollectedError(due.amountMinor, input.cash);
          if (why) {
            throw new ApiException(422, 'VALIDATION_FAILED', why, [
              { path: 'cash.reason', message: why },
            ]);
          }
        }
        const now = new Date();
        const finished = input.status !== 'OUT_FOR_DELIVERY';
        await this.setActor(tx, actor, input.failureReason ?? `Delivery ${input.status}`);
        await tx.deliveryAssignment.update({
          where: { id: assignmentId },
          data: {
            status: input.status,
            ...(input.status === 'OUT_FOR_DELIVERY' ? { outForDeliveryAt: now } : {}),
            ...(finished ? { finishedAt: now } : {}),
            ...(input.status === 'FAILED' ? { failureReason: input.failureReason } : {}),
            ...(input.proofNote ? { proofNote: input.proofNote } : {}),
          },
        });
        if (due && input.cash) {
          // With the rider until a branch person counts it; the payment is recorded then.
          await tx.cashCollection.create({
            data: {
              brandId,
              branchId: assignment.branchId,
              orderId,
              deliveryAssignmentId: assignmentId,
              riderStaffId: assignment.riderStaffId,
              currencyCode: due.currencyCode,
              dueMinor: due.amountMinor,
              collectedMinor: input.cash.amountMinor,
              reason: input.cash.reason ?? null,
              collectedAt: now,
            },
          });
        }
        await this.moveFulfillment(tx, order, FULFILLMENT_OF[input.status]);
        if (input.status === 'DELIVERED' && order.status === 'IN_PROGRESS') {
          await tx.customerOrder.update({ where: { id: orderId }, data: { status: 'COMPLETED' } });
        }
        await tx.orderActivity.create({
          data: {
            brandId,
            orderId,
            kind: 'DELIVERY_STATUS',
            refType: 'delivery_assignment',
            refId: assignmentId,
            fromStatus: assignment.status,
            toStatus: input.status,
            actorStaffId: actor.staffId,
            detail: {
              attempt: assignment.attempt,
              failureReason: input.failureReason ?? null,
              ...(due && input.cash ? { cashCollectedMinor: input.cash.amountMinor } : {}),
            },
          },
        });
        await this.access.recordFor(tx, actor, {
          brandId,
          marketId: order.marketId,
          branchId: order.branchId,
          action: 'order.delivery_update',
          targetType: 'order',
          targetId: orderId,
          before: { status: assignment.status },
          after: { status: input.status, attempt: assignment.attempt },
        });
        if (input.status !== 'CANCELLED') {
          await this.notifications.publish(tx, {
            brandId,
            orderId,
            event: DELIVERY_EVENT[input.status],
            key: `assignment:${assignmentId}`,
          });
        }
        return { id: assignmentId, attempt: assignment.attempt, status: input.status };
      },
    );
  }

  // ------------------------------------------------------------------ cancel and amend

  /**
   * Cancels an order (D6-06): free before production starts, and with a reason after it. Open
   * production tasks and a rider not yet on the road are cancelled, coupon and promotion use is
   * given back, the hold is released, and a confirmed sale returns its stock to the shelf (only when
   * production has not started: what was made is not put back) and its slot place. Money already
   * paid is not moved here; the answer says how much is owed so a refund can be requested (step
   * 6.8). Any cancellation fee is a manual finance decision.
   */
  cancel(actor: AdminActor, brandId: string, orderId: string, input: CancelOrderInput) {
    return this.access
      .runReaching(actor, brandId, ['orders.cancel'], async (tx) => {
        const order = await this.load(tx, actor, brandId, orderId, 'orders.cancel');
        if (!orderMachine.can(order.status, 'CANCELLED')) {
          throw conflict(`An order that is ${order.status.toLowerCase()} cannot be cancelled`);
        }
        if (['DELIVERED', 'PICKED_UP'].includes(order.fulfillmentStatus)) {
          throw conflict('This order was delivered; a return or refund is a separate step');
        }
        const assignments = await tx.deliveryAssignment.findMany({
          where: { orderId, status: { in: ['ASSIGNED', 'OUT_FOR_DELIVERY'] } },
        });
        if (assignments.some((a) => a.status === 'OUT_FOR_DELIVERY')) {
          throw conflict('This order is out for delivery; fail or deliver it first');
        }
        await this.setActor(tx, actor, input.reason);
        const tasks = await tx.productionTask.findMany({
          where: { orderId, status: { not: 'CANCELLED' } },
          select: { id: true },
        });
        for (const t of tasks) {
          await tx.productionTask.update({ where: { id: t.id }, data: { status: 'CANCELLED' } });
        }
        for (const a of assignments) {
          await tx.deliveryAssignment.update({
            where: { id: a.id },
            data: { status: 'CANCELLED', finishedAt: new Date() },
          });
        }
        if (assignments.length > 0) await this.moveFulfillment(tx, order, 'UNASSIGNED');
        await tx.customerOrder.update({
          where: { id: orderId },
          data: {
            status: 'CANCELLED',
            cancelledAt: new Date(),
            cancelledByStaffId: actor.staffId,
            cancelReason: input.reason,
          },
        });
        await giveBackPromotionUsage(tx, orderId);
        await this.notifications.publish(tx, {
          brandId,
          orderId,
          event: 'ORDER_CANCELLED',
          key: 'cancelled',
        });
        const payment = await tx.payment.findFirst({
          where: { orderId },
          select: { paidMinor: true, refundedMinor: true },
        });
        const refundDueMinor = Math.max(
          (payment?.paidMinor ?? 0) - (payment?.refundedMinor ?? 0),
          0,
        );
        const cart = await tx.cart.findFirst({
          where: { brandId, convertedOrderId: orderId },
          select: { id: true },
        });
        const afterProduction = order.productionStartedAt !== null;
        await this.access.recordFor(tx, actor, {
          brandId,
          marketId: order.marketId,
          branchId: order.branchId,
          action: 'order.cancel',
          targetType: 'order',
          targetId: orderId,
          before: { status: order.status },
          after: { status: 'CANCELLED', reason: input.reason, afterProduction, refundDueMinor },
        });
        return { cartId: cart?.id ?? null, refundDueMinor, afterProduction };
      })
      .then(async (done) => {
        let stockReleased = true;
        if (done.cartId) {
          try {
            await this.reservations.reverseSale(brandId, `cart:${done.cartId}`, orderId, {
              restock: !done.afterProduction,
              actorStaffId: actor.staffId,
            });
          } catch {
            // The order is cancelled; the expiry job frees any hold still running.
            stockReleased = false;
          }
        }
        return {
          id: orderId,
          status: 'CANCELLED' as const,
          refundDueMinor: done.refundDueMinor,
          stockReleased,
          stockReturned: stockReleased && !done.afterProduction,
        };
      });
  }

  /**
   * Corrects the details of a placed order that do not change its price (D6-04): contact,
   * recipient, address text, gift message, instructions. Allowed until production starts. It is a
   * recorded amendment, never a silent change: a new revision of the order with the same totals, the
   * lines and promotions carried over, the reason, and a timeline entry.
   */
  amend(actor: AdminActor, brandId: string, orderId: string, input: AmendOrderInput) {
    return this.access.runReaching(actor, brandId, ['orders.edit'], async (tx) => {
      const order = await this.load(tx, actor, brandId, orderId, 'orders.edit');
      if (!['PENDING_PAYMENT', 'CONFIRMED', 'ON_HOLD'].includes(order.status)) {
        throw conflict(`An order that is ${order.status.toLowerCase()} cannot be amended`);
      }
      if (order.productionStartedAt) {
        throw conflict(
          'Production has started; only notes, delivery updates and cancellation remain',
        );
      }
      const full = await tx.customerOrder.findUniqueOrThrow({ where: { id: orderId } });
      const revision = full.currentRevision + 1;
      const defined = <T extends object>(o: T | undefined): Partial<T> =>
        Object.fromEntries(
          Object.entries(o ?? {}).filter(([, v]) => v !== undefined),
        ) as Partial<T>;
      const contact = defined(input.contact);
      const recipient = defined(input.recipient);
      const address = defined(input.address);
      const data = {
        ...(contact.name !== undefined ? { contactName: contact.name } : {}),
        ...(contact.email !== undefined ? { contactEmail: contact.email } : {}),
        ...(contact.phone !== undefined ? { contactPhone: contact.phone } : {}),
        ...(recipient.name !== undefined ? { recipientName: recipient.name } : {}),
        ...(recipient.phone !== undefined ? { recipientPhone: recipient.phone } : {}),
        ...(Object.keys(address).length > 0
          ? { deliveryAddress: { ...(full.deliveryAddress as object), ...address } }
          : {}),
        ...(input.giftMessage !== undefined ? { giftMessage: input.giftMessage } : {}),
        ...(input.anonymousGift !== undefined ? { anonymousGift: input.anonymousGift } : {}),
        ...(input.instructions !== undefined ? { instructions: input.instructions } : {}),
      };
      const totals = {
        currency: full.currencyCode,
        subtotalMinor: full.subtotalMinor,
        discountMinor: full.discountMinor,
        deliveryFeeMinor: full.deliveryFeeMinor,
        taxMinor: full.taxMinor,
        totalMinor: full.totalMinor,
      };
      const created = await tx.orderRevision.create({
        data: {
          brandId,
          orderId,
          revision,
          staffId: actor.staffId,
          reason: input.reason,
          beforeTotals: totals,
          afterTotals: totals,
          priceEffectMinor: 0,
        },
      });
      await tx.$executeRaw`SELECT set_config('app.order_amendment_id', ${created.id}, true)`;
      await this.setActor(tx, actor, input.reason);
      const lines = await tx.orderLine.findMany({
        where: { orderId, revision: full.currentRevision },
        orderBy: { position: 'asc' },
      });
      await tx.orderLine.createMany({
        data: lines.map(({ id: _id, ...l }) => ({
          ...l,
          revision,
          name: l.name as Prisma.InputJsonValue,
          options: l.options as Prisma.InputJsonValue,
          addOns: l.addOns as Prisma.InputJsonValue,
          bundleItems: l.bundleItems as Prisma.InputJsonValue,
        })),
      });
      const promotions = await tx.orderPromotion.findMany({
        where: { orderId, revision: full.currentRevision },
      });
      await tx.orderPromotion.createMany({
        data: promotions.map(({ id: _id, ...p }) => ({
          ...p,
          revision,
          name: p.name as Prisma.InputJsonValue,
        })),
      });
      await tx.customerOrder.update({
        where: { id: orderId },
        data: { ...data, currentRevision: revision },
      });
      const fields = Object.keys(data);
      await tx.orderActivity.create({
        data: {
          brandId,
          orderId,
          kind: 'REVISION',
          refType: 'order_revision',
          refId: created.id,
          actorStaffId: actor.staffId,
          detail: { revision, fields, reason: input.reason },
        },
      });
      await this.access.recordFor(tx, actor, {
        brandId,
        marketId: order.marketId,
        branchId: order.branchId,
        action: 'order.amend',
        targetType: 'order',
        targetId: orderId,
        after: { revision, fields, reason: input.reason },
      });
      return { id: orderId, revision, fields };
    });
  }

  // ------------------------------------------------------------------ helpers

  /**
   * Loads the order and checks scope: some permission of `anyOf` must be held over the order's own
   * market and branch. An order the actor cannot see at all is "not found"; one they can see but
   * lack the permission over is forbidden.
   */
  // ------------------------------------------------------------------ return and pickup (6.7)

  /** A failed delivery that will not be tried again: the goods came back to the branch. */
  markReturned(actor: AdminActor, brandId: string, orderId: string, input: OrderReasonInput) {
    return this.access.runReaching(actor, brandId, ['delivery.assign'], async (tx) => {
      const order = await this.load(tx, actor, brandId, orderId, 'delivery.assign');
      if (order.fulfillmentStatus !== 'FAILED_DELIVERY') {
        throw conflict('Only an order whose delivery failed can be marked as returned');
      }
      await this.setActor(tx, actor, input.reason);
      await this.moveFulfillment(tx, order, 'RETURNED');
      await this.fulfillmentActivity(tx, actor, order, 'FAILED_DELIVERY', 'RETURNED', input.reason);
      return { id: orderId, fulfillmentStatus: 'RETURNED' as const };
    });
  }

  /** Pickup orders: ready for collection at the branch, then collected (completes the order). */
  pickup(actor: AdminActor, brandId: string, orderId: string, input: PickupUpdateInput) {
    return this.access.runReaching(actor, brandId, ['delivery.update'], async (tx) => {
      const order = await this.load(tx, actor, brandId, orderId, 'delivery.update');
      if (!order.branchId) throw conflict('Assign the order to a branch first');
      if (order.status !== 'CONFIRMED' && order.status !== 'IN_PROGRESS') {
        throw conflict(
          `A ${order.status.toLowerCase().replace(/_/g, ' ')} order cannot be handed over`,
        );
      }
      const from = order.fulfillmentStatus;
      if (input.status === 'PICKUP_READY') {
        if (from !== 'UNASSIGNED' && from !== 'ASSIGNED') {
          throw conflict('This order is already past the point of being made ready for pickup');
        }
        const rider = await tx.deliveryAssignment.count({
          where: { orderId, status: { in: ['ASSIGNED', 'OUT_FOR_DELIVERY'] } },
        });
        if (rider > 0) throw conflict('A rider is assigned to this order; take them off first');
        await this.assertProductionReady(tx, orderId);
      } else if (from !== 'PICKUP_READY') {
        throw conflict('The order must be ready for pickup first');
      }
      await this.setActor(tx, actor, `Pickup ${input.status}`);
      if (from === 'UNASSIGNED') await this.moveFulfillment(tx, order, 'ASSIGNED');
      await tx.customerOrder.update({
        where: { id: orderId },
        data: { fulfillmentStatus: input.status },
      });
      if (input.status === 'PICKED_UP' && order.status === 'IN_PROGRESS') {
        await tx.customerOrder.update({ where: { id: orderId }, data: { status: 'COMPLETED' } });
      }
      await this.fulfillmentActivity(tx, actor, order, from, input.status, null);
      await this.notifications.publish(tx, {
        brandId,
        orderId,
        event: input.status === 'PICKUP_READY' ? 'ORDER_READY' : 'ORDER_DELIVERED',
        key: input.status === 'PICKUP_READY' ? 'ready' : 'collected',
      });
      return { id: orderId, fulfillmentStatus: input.status };
    });
  }

  private async fulfillmentActivity(
    tx: Tx,
    actor: AdminActor,
    order: LoadedOrder,
    from: string,
    to: string,
    reason: string | null,
  ): Promise<void> {
    await tx.orderActivity.create({
      data: {
        brandId: order.brandId,
        orderId: order.id,
        kind: 'DELIVERY_STATUS',
        fromStatus: from,
        toStatus: to,
        actorStaffId: actor.staffId,
        detail: { reason },
      },
    });
    await this.access.recordFor(tx, actor, {
      brandId: order.brandId,
      marketId: order.marketId,
      branchId: order.branchId,
      action: 'order.fulfillment_update',
      targetType: 'order',
      targetId: order.id,
      before: { fulfillmentStatus: from },
      after: { fulfillmentStatus: to },
    });
  }

  /** Nothing leaves the branch while a production task is still open. */
  private async assertProductionReady(tx: Tx, orderId: string): Promise<void> {
    const open = await tx.productionTask.count({
      where: { orderId, status: { notIn: ['READY', 'CANCELLED'] } },
    });
    if (open > 0) throw conflict('Production of this order is not finished');
  }

  private async load(
    tx: Tx,
    actor: AdminActor,
    brandId: string,
    orderId: string,
    ...anyOf: string[]
  ): Promise<LoadedOrder> {
    // Every action but a pure read locks the order row first, so two people acting at once are
    // served one after the other and the second sees the first one's result (and is refused by the
    // state machine instead of repeating the action).
    if (!anyOf.includes('orders.view')) {
      await tx.$queryRaw`SELECT id FROM customer_order WHERE id = ${orderId}::uuid FOR UPDATE`;
    }
    const order = await tx.customerOrder.findFirst({
      where: { id: orderId, brandId },
      select: {
        id: true,
        brandId: true,
        marketId: true,
        branchId: true,
        number: true,
        status: true,
        fulfillmentStatus: true,
        productionStartedAt: true,
      },
    });
    if (!order) throw notFound('Order');
    if (anyOf.some((p) => canOnOrder(actor, p, order))) return order;
    throw canOnOrder(actor, 'orders.view', order) ? forbidden() : notFound('Order');
  }

  private assertPlaced(order: LoadedOrder): void {
    if (order.status === 'DRAFT') throw conflict('This order has not been placed yet');
  }

  /** Who and why, for the status history trigger. */
  private async setActor(tx: Tx, actor: AdminActor, reason: string): Promise<void> {
    await tx.$executeRaw`SELECT set_config('app.actor_staff_id', ${actor.staffId}, true)`;
    await tx.$executeRaw`SELECT set_config('app.status_reason', ${reason}, true)`;
  }

  private async moveFulfillment(
    tx: Tx,
    order: LoadedOrder,
    target: FulfillmentStatus,
  ): Promise<void> {
    if (order.fulfillmentStatus === target) return;
    await tx.customerOrder.update({
      where: { id: order.id },
      data: { fulfillmentStatus: target },
    });
  }

  private async assertRider(tx: Tx, riderStaffId: string, order: LoadedOrder): Promise<void> {
    const rider = await tx.staffUser.findFirst({
      where: { id: riderStaffId, status: 'ACTIVE' },
      select: { id: true },
    });
    const grants = rider ? await this.authorization.loadGrants(rider.id) : [];
    const ok = can(grants, 'delivery.update', {
      brandId: order.brandId,
      marketId: order.marketId,
      branchId: order.branchId,
    });
    if (!ok) throw conflict('That person cannot deliver orders of this branch');
  }
}
