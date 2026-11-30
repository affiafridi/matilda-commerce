import { z } from 'zod';
import { idempotencyKeySchema, machine } from './commerce.ts';

/**
 * Shared contracts of order and production management (Phase 6, docs/PHASE-6-PLAN.md,
 * docs/ORDER-MANAGEMENT.md). State machines are the single source: the API checks them in the
 * services and, from step 6.2, the database triggers must allow exactly the same transitions
 * (a test keeps them identical, as for the Phase 5 machines). Money is integer minor units.
 */

/** Where an order came from, recorded on every order (D6-02). */
export const ORDER_SOURCES = [
  'WEBSITE',
  'WHATSAPP',
  'PHONE',
  'WALK_IN',
  'MANUAL',
  'EXTERNAL',
] as const;
export const orderSourceSchema = z.enum(ORDER_SOURCES);
export type OrderSource = z.infer<typeof orderSourceSchema>;
/** Sources a staff member may pick when creating an order by hand. */
export const MANUAL_ORDER_SOURCES = ['WHATSAPP', 'PHONE', 'WALK_IN', 'MANUAL'] as const;
export const manualOrderSourceSchema = z.enum(MANUAL_ORDER_SOURCES);

// ---------------------------------------------------------------- production (D6-01, D6-05)

export const PRODUCTION_STATUSES = [
  'QUEUED',
  'ASSIGNED',
  'IN_PREPARATION',
  'QUALITY_CHECK',
  'READY',
  'REWORK',
  'CANCELLED',
] as const;
export const productionStatusSchema = z.enum(PRODUCTION_STATUSES);
export type ProductionStatus = z.infer<typeof productionStatusSchema>;
export const productionMachine = machine<ProductionStatus>({
  QUEUED: ['ASSIGNED', 'IN_PREPARATION', 'CANCELLED'],
  ASSIGNED: ['QUEUED', 'IN_PREPARATION', 'CANCELLED'],
  IN_PREPARATION: ['QUALITY_CHECK', 'READY', 'CANCELLED'],
  QUALITY_CHECK: ['READY', 'REWORK', 'CANCELLED'],
  READY: ['REWORK', 'CANCELLED'],
  REWORK: ['IN_PREPARATION', 'CANCELLED'],
  CANCELLED: [],
});

// ---------------------------------------------------------------- delivery assignment (D6-07)

export const DELIVERY_ASSIGNMENT_STATUSES = [
  'ASSIGNED',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'FAILED',
  'CANCELLED',
] as const;
export const deliveryAssignmentStatusSchema = z.enum(DELIVERY_ASSIGNMENT_STATUSES);
export type DeliveryAssignmentStatus = z.infer<typeof deliveryAssignmentStatusSchema>;
export const deliveryAssignmentMachine = machine<DeliveryAssignmentStatus>({
  ASSIGNED: ['OUT_FOR_DELIVERY', 'CANCELLED'],
  OUT_FOR_DELIVERY: ['DELIVERED', 'FAILED'],
  FAILED: [],
  DELIVERED: [],
  CANCELLED: [],
});

// ---------------------------------------------------------------- refunds (D6-08)

export const REFUND_STATUSES = [
  'REQUESTED',
  'APPROVED',
  'REJECTED',
  'PROCESSING',
  'COMPLETED',
  'FAILED',
] as const;
export const refundStatusSchema = z.enum(REFUND_STATUSES);
export type RefundStatus = z.infer<typeof refundStatusSchema>;
export const refundMachine = machine<RefundStatus>({
  REQUESTED: ['APPROVED', 'REJECTED'],
  APPROVED: ['PROCESSING'],
  PROCESSING: ['COMPLETED', 'FAILED'],
  FAILED: ['PROCESSING'],
  REJECTED: [],
  COMPLETED: [],
});

// ---------------------------------------------------------------- documents (D6-10)

export const DOCUMENT_KINDS = ['INVOICE', 'RECEIPT', 'CREDIT_NOTE'] as const;
export const documentKindSchema = z.enum(DOCUMENT_KINDS);
export type DocumentKind = z.infer<typeof documentKindSchema>;

// ---------------------------------------------------------------- notifications (D6-12)

export const NOTIFICATION_CHANNELS = ['EMAIL', 'IN_APP', 'WHATSAPP', 'SMS'] as const;
export const notificationChannelSchema = z.enum(NOTIFICATION_CHANNELS);
export type NotificationChannel = z.infer<typeof notificationChannelSchema>;

/** Transactional events published by the order, payment, production, delivery and refund code. */
export const NOTIFICATION_EVENTS = [
  'ORDER_CONFIRMED',
  'PAYMENT_RECEIVED',
  'PAYMENT_FAILED',
  'ORDER_CANCELLED',
  'PRODUCTION_STARTED',
  'ORDER_READY',
  'OUT_FOR_DELIVERY',
  'ORDER_DELIVERED',
  'DELIVERY_FAILED',
  'REFUND_REQUESTED',
  'REFUND_COMPLETED',
  'DOCUMENT_ISSUED',
] as const;
export const notificationEventSchema = z.enum(NOTIFICATION_EVENTS);
export type NotificationEvent = z.infer<typeof notificationEventSchema>;

export const NOTIFICATION_JOB_STATUSES = ['PENDING', 'SENDING', 'SENT', 'FAILED', 'DEAD'] as const;
export const notificationJobStatusSchema = z.enum(NOTIFICATION_JOB_STATUSES);
export type NotificationJobStatus = z.infer<typeof notificationJobStatusSchema>;
export const notificationJobMachine = machine<NotificationJobStatus>({
  PENDING: ['SENDING'],
  SENDING: ['SENT', 'FAILED'],
  FAILED: ['SENDING', 'DEAD'],
  SENT: [],
  DEAD: [],
});

// ---------------------------------------------------------------- request shapes

/** A reason is required wherever staff override, cancel, refund or otherwise break the default. */
export const staffReasonSchema = z.string().trim().min(3).max(500);

export const orderNoteSchema = z.object({
  body: z.string().trim().min(1).max(2000),
  /** Internal notes are never shown to the customer. */
  internal: z.boolean().default(true),
});
export type OrderNoteInput = z.infer<typeof orderNoteSchema>;

export const cancelOrderSchema = z.object({ reason: staffReasonSchema });
export type CancelOrderInput = z.infer<typeof cancelOrderSchema>;

export const refundRequestSchema = z.object({
  amountMinor: z.number().int().positive(),
  reason: staffReasonSchema,
  idempotencyKey: idempotencyKeySchema,
});
export type RefundRequestInput = z.infer<typeof refundRequestSchema>;
