import { Injectable } from '@nestjs/common';
import {
  type ProductionAssignInput,
  type ProductionStatus,
  type ProductionStatusUpdateInput,
  productionMachine,
} from '@matilda/validation';
import { ApiException } from '../../common/errors/api-exception';
import { PrismaService } from '../../database/prisma.service';
import { withScope } from '../../database/scope';
import { type AdminActor, notFound } from '../admin/admin-common';
import type { Tx } from '../admin/brand-access';
import { addDays, toMinutes, zonedInstant } from '../availability/local-time';
import { AuthorizationService } from '../iam/authorization/authorization.service';
import { can } from '../iam/authorization/scope';
import { NotificationsService } from '../notifications/notifications.service';
import { canOnOrder, orderVisibility } from '../orders/order-scope';
import { OrdersAccess } from '../orders/orders.service';

const conflict = (message: string) => new ApiException(409, 'ORDER_STATE_CONFLICT', message);

/** Tasks are planned for orders confirmed within this many days (the sweep backstop). */
const PLAN_WINDOW_DAYS = 3;

const hhmm = (time: Date | null): number | null =>
  time ? toMinutes(time.toISOString().slice(11, 16)) : null;

/** A shop-floor view: what to make, by when, and the instructions. Never prices, payment or contact. */
const TASK_VIEW = {
  id: true,
  status: true,
  assigneeStaffId: true,
  dueAt: true,
  instructions: true,
  startedAt: true,
  readyAt: true,
  branchId: true,
  order: {
    select: {
      id: true,
      number: true,
      status: true,
      deliveryDate: true,
      slotStart: true,
      slotEnd: true,
      deliveryMethodKind: true,
      giftMessage: true,
    },
  },
  line: {
    select: {
      name: true,
      sku: true,
      quantity: true,
      options: true,
      addOns: true,
      bundleItems: true,
    },
  },
} as const;

/**
 * Production (Phase 6 step 6.6, docs/PHASE-6-PLAN.md): tasks planned from the product lines of a
 * confirmed order, the board a branch works from, and the focused view that hides everything not
 * needed to make the item (D6-05). Permissions are checked over the order's market and branch;
 * the database refuses an illegal status change and the start of production before the order is
 * paid enough (the policy of D6-02).
 */
@Injectable()
export class ProductionService {
  constructor(
    private readonly access: OrdersAccess,
    private readonly authorization: AuthorizationService,
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  // ------------------------------------------------------------------ planning

  /**
   * Creates the missing tasks of one order: one per product line of the current revision whose
   * product has a preparation time. Needs a confirmed order that has a branch; safe to call again.
   * Returns the number of tasks created.
   */
  async planOrder(tx: Tx, brandId: string, orderId: string): Promise<number> {
    const order = await tx.customerOrder.findFirst({
      where: { id: orderId, brandId },
      include: {
        market: { select: { timezone: true } },
        lines: { where: { kind: 'PRODUCT' } },
        productionTasks: { select: { orderLineId: true } },
      },
    });
    if (!order || !order.branchId) return 0;
    if (order.status !== 'CONFIRMED' && order.status !== 'IN_PROGRESS') return 0;
    const planned = new Set(order.productionTasks.map((t) => t.orderLineId));
    const lines = order.lines.filter(
      (l) => l.revision === order.currentRevision && !planned.has(l.id),
    );
    if (lines.length === 0) return 0;
    const products = await tx.product.findMany({
      where: { id: { in: lines.flatMap((l) => (l.productId ? [l.productId] : [])) } },
      select: { id: true, prepTimeMinutes: true },
    });
    const prep = new Map(products.map((p) => [p.id, p.prepTimeMinutes ?? 0]));
    const day = order.deliveryDate?.toISOString().slice(0, 10) ?? null;
    const start = hhmm(order.slotStart) ?? 0;
    let created = 0;
    for (const line of lines) {
      const minutes = line.productId ? (prep.get(line.productId) ?? 0) : 0;
      if (minutes <= 0) continue;
      const due = day
        ? new Date(zonedInstant(day, start, order.market.timezone).getTime() - minutes * 60_000)
        : new Date(order.confirmedAt ?? order.createdAt);
      await tx.productionTask.create({
        data: {
          brandId,
          orderId,
          orderLineId: line.id,
          branchId: order.branchId,
          dueAt: due,
          instructions: this.instructionsOf(line, order.giftMessage, order.instructions),
        },
      });
      created += 1;
    }
    if (created > 0) {
      await tx.orderActivity.create({
        data: {
          brandId,
          orderId,
          kind: 'PRODUCTION_STATUS',
          toStatus: 'QUEUED',
          detail: { tasks: created },
        },
      });
    }
    return created;
  }

  /** Best-effort planning right after payment confirms an order; the sweep is the backstop. */
  async planAfterConfirmation(brandId: string, orderId: string): Promise<void> {
    try {
      await withScope(this.prisma.client, { brandIds: [brandId] }, (tx) =>
        this.planOrder(tx, brandId, orderId),
      );
    } catch {
      // The periodic sweep plans it later; confirming the order must not fail because of this.
    }
  }

  /** Backstop for orders confirmed without tasks (no branch yet, or planning failed). */
  async planPending(now = new Date()): Promise<number> {
    const since = new Date(now.getTime() - PLAN_WINDOW_DAYS * 86_400_000);
    const due = await withScope(this.prisma.client, { brandIds: [], platform: true }, (tx) =>
      tx.customerOrder.findMany({
        where: {
          status: { in: ['CONFIRMED', 'IN_PROGRESS'] },
          branchId: { not: null },
          confirmedAt: { gte: since },
          productionTasks: { none: {} },
          lines: { some: { kind: 'PRODUCT' } },
        },
        select: { id: true, brandId: true },
        take: 200,
      }),
    );
    let total = 0;
    for (const o of due) {
      total += await withScope(this.prisma.client, { brandIds: [o.brandId] }, (tx) =>
        this.planOrder(tx, o.brandId, o.id),
      ).catch(() => 0);
    }
    return total;
  }

  /** Staff can plan an order's tasks on demand, for example after assigning its branch. */
  plan(actor: AdminActor, brandId: string, orderId: string) {
    return this.access.runReaching(actor, brandId, ['production.assign'], async (tx) => {
      const order = await this.loadOrder(tx, actor, brandId, orderId, 'production.assign');
      if (!order.branchId) throw conflict('Assign the order to a branch first');
      const created = await this.planOrder(tx, brandId, orderId);
      return { created };
    });
  }

  // ------------------------------------------------------------------ board and focused view

  /** The branch board: open tasks by due time, filtered, within the actor's scope. */
  board(
    actor: AdminActor,
    brandId: string,
    query: {
      branchId?: string | undefined;
      date?: string | undefined;
      status?: ProductionStatus | undefined;
      assigneeStaffId?: string | undefined;
    },
  ) {
    return this.access.runReaching(actor, brandId, ['production.view'], async (tx) => {
      const day = query.date ?? null;
      const tasks = await tx.productionTask.findMany({
        where: {
          brandId,
          order: orderVisibility(actor, brandId, 'production.view'),
          ...(query.branchId ? { branchId: query.branchId } : {}),
          ...(query.status
            ? { status: query.status }
            : { status: { notIn: ['CANCELLED' as const] } }),
          ...(query.assigneeStaffId ? { assigneeStaffId: query.assigneeStaffId } : {}),
          ...(day
            ? {
                dueAt: {
                  gte: new Date(`${day}T00:00:00Z`),
                  lt: new Date(`${addDays(day, 1)}T00:00:00Z`),
                },
              }
            : {}),
        },
        orderBy: [{ dueAt: 'asc' }, { createdAt: 'asc' }],
        take: 500,
        select: TASK_VIEW,
      });
      return { items: tasks.map((t) => this.view(t)) };
    });
  }

  /** One task as the baker sees it. */
  get(actor: AdminActor, brandId: string, taskId: string) {
    return this.access.runReaching(actor, brandId, ['production.view'], async (tx) => {
      const task = await tx.productionTask.findFirst({
        where: { id: taskId, brandId, order: orderVisibility(actor, brandId, 'production.view') },
        select: TASK_VIEW,
      });
      if (!task) throw notFound('Production task');
      return this.view(task);
    });
  }

  // ------------------------------------------------------------------ actions

  updateStatus(
    actor: AdminActor,
    brandId: string,
    taskId: string,
    input: ProductionStatusUpdateInput,
  ) {
    return this.access.runReaching(actor, brandId, ['production.update'], async (tx) => {
      const { task, order } = await this.loadTask(tx, actor, brandId, taskId, 'production.update');
      if (order.status !== 'CONFIRMED' && order.status !== 'IN_PROGRESS') {
        throw conflict(`Production cannot continue while the order is ${order.status}`);
      }
      if (!productionMachine.can(task.status, input.status)) {
        throw conflict(`A task cannot go from ${task.status} to ${input.status}`);
      }
      await this.setActor(tx, actor, input.reason ?? 'Production update');
      const now = new Date();
      try {
        await tx.productionTask.update({
          where: { id: taskId },
          data: {
            status: input.status,
            ...(input.status === 'IN_PREPARATION' && !task.startedAt ? { startedAt: now } : {}),
            ...(input.status === 'READY' ? { readyAt: now } : {}),
            ...(input.status === 'REWORK' ? { readyAt: null } : {}),
          },
        });
      } catch (error) {
        throw this.refusal(error);
      }
      if (order.status === 'CONFIRMED' && input.status === 'IN_PREPARATION') {
        await tx.customerOrder.update({ where: { id: order.id }, data: { status: 'IN_PROGRESS' } });
        await this.notifications.publish(tx, {
          brandId,
          orderId: order.id,
          event: 'PRODUCTION_STARTED',
          key: 'started',
        });
      }
      if (input.status === 'READY') {
        const open = await tx.productionTask.count({
          where: { orderId: order.id, status: { notIn: ['READY', 'CANCELLED'] } },
        });
        if (open === 0) {
          await this.notifications.publish(tx, {
            brandId,
            orderId: order.id,
            event: 'ORDER_READY',
            key: 'ready',
          });
        }
      }
      await tx.orderActivity.create({
        data: {
          brandId,
          orderId: order.id,
          kind: 'PRODUCTION_STATUS',
          refType: 'production_task',
          refId: taskId,
          fromStatus: task.status,
          toStatus: input.status,
          actorStaffId: actor.staffId,
          detail: input.reason ? { reason: input.reason } : {},
        },
      });
      await this.access.recordFor(tx, actor, {
        brandId,
        marketId: order.marketId,
        branchId: order.branchId,
        action: 'production.status',
        targetType: 'production_task',
        targetId: taskId,
        before: { status: task.status },
        after: { status: input.status },
      });
      return { id: taskId, status: input.status };
    });
  }

  assign(actor: AdminActor, brandId: string, taskId: string, input: ProductionAssignInput) {
    return this.access.runReaching(actor, brandId, ['production.assign'], async (tx) => {
      const { task, order } = await this.loadTask(tx, actor, brandId, taskId, 'production.assign');
      if (task.status !== 'QUEUED' && task.status !== 'ASSIGNED') {
        throw conflict('Only a task that has not started can be given to someone else');
      }
      if (order.status !== 'CONFIRMED' && order.status !== 'IN_PROGRESS') {
        throw conflict(`The order is ${order.status}`);
      }
      if (input.assigneeStaffId) await this.assertAssignee(tx, input.assigneeStaffId, order);
      const next: ProductionStatus = input.assigneeStaffId ? 'ASSIGNED' : 'QUEUED';
      await this.setActor(tx, actor, 'Production assignment');
      await tx.productionTask.update({
        where: { id: taskId },
        data: { assigneeStaffId: input.assigneeStaffId, status: next },
      });
      await tx.orderActivity.create({
        data: {
          brandId,
          orderId: order.id,
          kind: 'ASSIGNMENT',
          refType: 'production_task',
          refId: taskId,
          fromStatus: task.status,
          toStatus: next,
          actorStaffId: actor.staffId,
          detail: { assigneeStaffId: input.assigneeStaffId },
        },
      });
      await this.access.recordFor(tx, actor, {
        brandId,
        marketId: order.marketId,
        branchId: order.branchId,
        action: 'production.assign',
        targetType: 'production_task',
        targetId: taskId,
        before: { assigneeStaffId: task.assigneeStaffId },
        after: { assigneeStaffId: input.assigneeStaffId },
      });
      return { id: taskId, status: next, assigneeStaffId: input.assigneeStaffId };
    });
  }

  // ------------------------------------------------------------------ helpers

  private async loadOrder(
    tx: Tx,
    actor: AdminActor,
    brandId: string,
    orderId: string,
    permission: string,
  ) {
    const order = await tx.customerOrder.findFirst({
      where: { id: orderId, brandId },
      select: { id: true, brandId: true, marketId: true, branchId: true, status: true },
    });
    if (!order) throw notFound('Order');
    if (canOnOrder(actor, permission, order)) return order;
    throw canOnOrder(actor, 'production.view', order)
      ? new ApiException(403, 'FORBIDDEN', 'You do not have permission to perform this action')
      : notFound('Order');
  }

  private async loadTask(
    tx: Tx,
    actor: AdminActor,
    brandId: string,
    taskId: string,
    permission: string,
  ) {
    const task = await tx.productionTask.findFirst({
      where: { id: taskId, brandId },
      include: {
        order: {
          select: { id: true, brandId: true, marketId: true, branchId: true, status: true },
        },
      },
    });
    if (!task) throw notFound('Production task');
    const order = task.order;
    if (canOnOrder(actor, permission, order)) return { task, order };
    throw canOnOrder(actor, 'production.view', order)
      ? new ApiException(403, 'FORBIDDEN', 'You do not have permission to perform this action')
      : notFound('Production task');
  }

  private async assertAssignee(
    tx: Tx,
    staffId: string,
    order: { brandId: string; marketId: string; branchId: string | null },
  ): Promise<void> {
    const person = await tx.staffUser.findFirst({
      where: { id: staffId, status: 'ACTIVE' },
      select: { id: true },
    });
    const grants = person ? await this.authorization.loadGrants(person.id) : [];
    if (!can(grants, 'production.update', order)) {
      throw conflict('That person cannot work on production at this branch');
    }
  }

  private async setActor(tx: Tx, actor: AdminActor, reason: string): Promise<void> {
    await tx.$executeRaw`SELECT set_config('app.actor_staff_id', ${actor.staffId}, true)`;
    await tx.$executeRaw`SELECT set_config('app.status_reason', ${reason}, true)`;
  }

  /** The database refuses some changes (not paid enough yet); report them as a state conflict. */
  private refusal(error: unknown): Error {
    const message = error instanceof Error ? error.message : '';
    if (message.includes('not been paid enough')) {
      return conflict('The order has not been paid enough for production to start');
    }
    return error instanceof Error ? error : new Error(String(error));
  }

  /** The text a baker needs: chosen options, add-ons, the order's message and instructions. */
  private instructionsOf(
    line: { options: unknown; addOns: unknown; bundleItems: unknown },
    giftMessage: string | null,
    instructions: string | null,
  ): string | null {
    const parts: string[] = [];
    for (const o of Array.isArray(line.options) ? line.options : []) {
      const item = o as { optionKey?: string; choiceKey?: string; text?: string | null };
      const value = item.text ?? item.choiceKey;
      if (value) parts.push(item.optionKey ? `${item.optionKey}: ${value}` : value);
    }
    if (Array.isArray(line.addOns) && line.addOns.length > 0) {
      parts.push(`Add-ons: ${line.addOns.length}`);
    }
    if (giftMessage) parts.push(`Card message: ${giftMessage}`);
    if (instructions) parts.push(`Notes: ${instructions}`);
    return parts.length > 0 ? parts.join('\n') : null;
  }

  private view(task: {
    id: string;
    status: ProductionStatus;
    assigneeStaffId: string | null;
    dueAt: Date;
    instructions: string | null;
    startedAt: Date | null;
    readyAt: Date | null;
    branchId: string;
    order: {
      id: string;
      number: string;
      status: string;
      deliveryDate: Date | null;
      slotStart: Date | null;
      slotEnd: Date | null;
      deliveryMethodKind: string | null;
      giftMessage: string | null;
    };
    line: {
      name: unknown;
      sku: string | null;
      quantity: number;
      options: unknown;
      addOns: unknown;
      bundleItems: unknown;
    };
  }) {
    const time = (t: Date | null) => (t ? t.toISOString().slice(11, 16) : null);
    return {
      id: task.id,
      status: task.status,
      branchId: task.branchId,
      assigneeStaffId: task.assigneeStaffId,
      dueAt: task.dueAt.toISOString(),
      startedAt: task.startedAt?.toISOString() ?? null,
      readyAt: task.readyAt?.toISOString() ?? null,
      instructions: task.instructions,
      order: {
        id: task.order.id,
        number: task.order.number,
        status: task.order.status,
        deliveryDate: task.order.deliveryDate?.toISOString().slice(0, 10) ?? null,
        slotStart: time(task.order.slotStart),
        slotEnd: time(task.order.slotEnd),
        deliveryMethodKind: task.order.deliveryMethodKind,
        giftMessage: task.order.giftMessage,
      },
      item: {
        name: task.line.name,
        sku: task.line.sku,
        quantity: task.line.quantity,
        options: task.line.options,
        addOns: task.line.addOns,
        bundleItems: task.line.bundleItems,
      },
    };
  }
}
