import { z } from 'zod';
import {
  cartLineInputSchema,
  checkoutStartSchema,
  couponCodeSchema,
  idempotencyKeySchema,
  machine,
} from './commerce.ts';
import { cashCollectedSchema } from './finance.ts';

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
  // Emails to the shop's own team (to the addresses chosen in Admin → Email → Alerts)
  'STAFF_NEW_ORDER',
  'STAFF_ORDER_CANCELLED',
  'STAFF_PAYMENT_FAILED',
  'STAFF_REFUND_REQUESTED',
  // Account emails, sent straight away with a one-time link (never queued or stored)
  'ACCOUNT_VERIFY_EMAIL',
  'ACCOUNT_ALREADY_EXISTS',
  'ACCOUNT_WELCOME',
  'ACCOUNT_PASSWORD_RESET',
  'ACCOUNT_PASSWORD_CHANGED',
  'ACCOUNT_DELETION_REQUESTED',
  'STAFF_INVITE',
  'STAFF_PASSWORD_RESET',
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

// ---------------------------------------------------------------- order management API (step 6.3)

/** A staff action that needs a written reason (hold, resume). */
export const orderReasonSchema = z.object({ reason: staffReasonSchema });
export type OrderReasonInput = z.infer<typeof orderReasonSchema>;

/** Assigning the order to the branch that fulfils it. */
export const assignBranchSchema = z.object({
  branchId: z.uuid(),
  reason: staffReasonSchema.optional(),
});
export type AssignBranchInput = z.infer<typeof assignBranchSchema>;

/** Assigning a rider to deliver the order (one attempt). */
export const assignRiderSchema = z.object({ riderStaffId: z.uuid() });
export type AssignRiderInput = z.infer<typeof assignRiderSchema>;

/** Moving a delivery assignment forward; a failed delivery needs the reason. */
export const deliveryUpdateSchema = z
  .object({
    status: z.enum(['OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED', 'CANCELLED']),
    failureReason: staffReasonSchema.optional(),
    proofNote: z.string().trim().min(1).max(500).optional(),
    /** Cash taken at the door, when finishing a cash on delivery trip (step 9.4, D9-05). */
    cash: cashCollectedSchema.optional(),
  })
  .refine((v) => v.status !== 'FAILED' || v.failureReason !== undefined, {
    message: 'A failed delivery needs a reason',
    path: ['failureReason'],
  });
export type DeliveryUpdateInput = z.infer<typeof deliveryUpdateSchema>;

// ---------------------------------------------------------------- manual orders (step 6.4, D6-03)

/**
 * Staff overrides of a manual order: a replacement delivery fee and an extra discount on the goods.
 * They need `orders.override_price` and a written reason, and are recorded on the order and the
 * audit log. A custom price for one item is entered as the extra discount.
 */
export const manualOverridesSchema = z
  .object({
    deliveryFeeMinor: z.number().int().min(0).max(10_000_000).optional(),
    extraDiscountMinor: z.number().int().positive().max(100_000_000).optional(),
    reason: staffReasonSchema,
  })
  .refine((v) => v.deliveryFeeMinor !== undefined || v.extraDiscountMinor !== undefined, {
    message: 'Give a delivery fee or an extra discount',
    path: ['deliveryFeeMinor'],
  });
export type ManualOverridesInput = z.infer<typeof manualOverridesSchema>;

/**
 * A staff-created order for a customer who ordered by phone, WhatsApp or in person. Priced,
 * checked against availability and held exactly like a website order; the total is always the
 * server's. Payment is then taken with the order's payment routes.
 */
export const manualOrderSchema = checkoutStartSchema.extend({
  marketId: z.uuid(),
  source: manualOrderSourceSchema,
  /** An existing customer of the brand; otherwise the order is for a guest contact. */
  customerId: z.uuid().optional(),
  lines: z.array(cartLineInputSchema).min(1).max(50),
  couponCode: couponCodeSchema.optional(),
  overrides: manualOverridesSchema.optional(),
  idempotencyKey: idempotencyKeySchema,
});
export type ManualOrderInput = z.infer<typeof manualOrderSchema>;

// ---------------------------------------------------------------- cancel and amend (step 6.5, D6-04, D6-06)

/**
 * Details of a placed order that can change without changing its price: who and where, and the
 * gift and delivery notes. The delivery area, day and slot stay (they set the fee, the zone and the
 * hold); changing them is a repricing amendment. Allowed until production starts, always with a
 * reason, and recorded as a new revision of the order.
 */
export const amendOrderSchema = z
  .object({
    reason: staffReasonSchema,
    contact: z
      .object({
        name: z.string().trim().min(1).max(120).optional(),
        email: z.string().trim().toLowerCase().email().max(254).optional(),
        phone: z
          .string()
          .trim()
          .regex(/^\+?[0-9 ()-]{6,30}$/, 'Enter a valid phone number')
          .optional(),
      })
      .optional(),
    recipient: z
      .object({
        name: z.string().trim().min(1).max(120).optional(),
        phone: z
          .string()
          .trim()
          .regex(/^\+?[0-9 ()-]{6,30}$/, 'Enter a valid phone number')
          .optional(),
      })
      .optional(),
    address: z
      .object({
        line1: z.string().trim().min(1).max(200).optional(),
        line2: z.string().trim().max(200).optional(),
        city: z.string().trim().max(100).optional(),
        notes: z.string().trim().max(300).optional(),
      })
      .optional(),
    giftMessage: z.string().trim().max(500).nullable().optional(),
    anonymousGift: z.boolean().optional(),
    instructions: z.string().trim().max(500).nullable().optional(),
  })
  .refine(
    (v) =>
      [v.contact, v.recipient, v.address].some(
        (o) => o && Object.values(o).some((x) => x !== undefined),
      ) ||
      v.giftMessage !== undefined ||
      v.anonymousGift !== undefined ||
      v.instructions !== undefined,
    { message: 'Change at least one detail', path: ['reason'] },
  );
export type AmendOrderInput = z.infer<typeof amendOrderSchema>;

// ---------------------------------------------------------------- production staff actions (step 6.6)

/** A baker or lead moving a task forward; rework needs the reason. */
export const productionStatusUpdateSchema = z
  .object({
    status: z.enum(['IN_PREPARATION', 'QUALITY_CHECK', 'READY', 'REWORK']),
    reason: staffReasonSchema.optional(),
  })
  .refine((v) => v.status !== 'REWORK' || v.reason != null, {
    path: ['reason'],
    message: 'A reason is required to send a task back for rework',
  });
export type ProductionStatusUpdateInput = z.infer<typeof productionStatusUpdateSchema>;

/** Giving a task to a person, or taking it back to the queue with `null`. */
export const productionAssignSchema = z.object({ assigneeStaffId: z.uuid().nullable() });
export type ProductionAssignInput = z.infer<typeof productionAssignSchema>;

// ---------------------------------------------------------------- delivery board and pickup (step 6.7)

/** Pickup orders: the goods are ready at the branch, then collected. */
export const pickupUpdateSchema = z.object({ status: z.enum(['PICKUP_READY', 'PICKED_UP']) });
export type PickupUpdateInput = z.infer<typeof pickupUpdateSchema>;

// ---------------------------------------------------------------- refund processing (step 6.8)

/** Offline refunds (cash on delivery, manual) are settled by finance and recorded with a reference. */
export const refundProcessSchema = z.object({
  reference: z.string().trim().min(3).max(120).optional(),
});
export type RefundProcessInput = z.infer<typeof refundProcessSchema>;

// ---------------------------------------------------------------- notification templates (step 6.10)

/** Channels that have an adapter in this phase; WhatsApp and SMS wait for a provider (D6-12). */
export const TEMPLATE_CHANNELS = ['EMAIL', 'IN_APP'] as const;

export const notificationTemplateSchema = z.object({
  /** Null is the brand-wide template; a market template overrides it. */
  marketId: z.uuid().nullish(),
  event: notificationEventSchema,
  channel: z.enum(TEMPLATE_CHANNELS),
  language: z
    .string()
    .trim()
    .regex(/^[a-z]{2,3}$/, 'Use a language code such as en or ar'),
  subject: z.string().trim().min(1).max(200).nullish(),
  body: z.string().trim().min(1).max(5000),
});
export type NotificationTemplateInput = z.infer<typeof notificationTemplateSchema>;

export const notificationPreviewSchema = z.object({
  subject: z.string().trim().max(200).nullish(),
  body: z.string().trim().min(1).max(5000),
});
export type NotificationPreviewInput = z.infer<typeof notificationPreviewSchema>;

// ---------------------------------------------------------------- customers (step 6.11)

/** A guest finds their order with its number and the email used to place it (D6-13). */
export const guestOrderLookupSchema = z.object({
  number: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{2,8}-[0-9]{4,12}$/),
  email: z.string().trim().toLowerCase().email().max(254),
});
export type GuestOrderLookupInput = z.infer<typeof guestOrderLookupSchema>;

/** A customer's own switch for one channel of transactional messages. */
export const notificationPreferenceSchema = z.object({
  channel: z.enum(TEMPLATE_CHANNELS),
  enabled: z.boolean(),
});
export type NotificationPreferenceInput = z.infer<typeof notificationPreferenceSchema>;

export const customerNoteSchema = z.object({ body: z.string().trim().min(1).max(2000) });
export type CustomerNoteInput = z.infer<typeof customerNoteSchema>;

/** What staff may correct on a customer; the email is the identity and is never edited here. */
export const staffCustomerUpdateSchema = z
  .object({
    fullName: z.string().trim().min(1).max(160),
    phone: z.string().trim().max(40).nullable(),
    preferredLanguage: z.string().trim().min(2).max(10).nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to change' });
export type StaffCustomerUpdateInput = z.infer<typeof staffCustomerUpdateSchema>;

// ---------------------------------------------------------------- documents (step 6.9)

/** Staff issue a document on request; an invoice and a credit note are also issued automatically. */
export const issueDocumentSchema = z.object({
  kind: documentKindSchema,
  /** Receipts: the payment attempt being acknowledged. */
  paymentAttemptId: z.uuid().optional(),
  /** Credit notes: the completed refund. */
  refundId: z.uuid().optional(),
});
export type IssueDocumentInput = z.infer<typeof issueDocumentSchema>;

// ---------------------------------------------------------------- repricing amendment (step 6.5, D6-04)

/**
 * Changing what an order still waiting for payment contains, and optionally its delivery day and
 * slot. The full new list of lines is sent; the server prices them again, checks the day and slot,
 * moves the hold, and records the change as a new revision with its price effect.
 */
export const repriceOrderSchema = z.object({
  reason: staffReasonSchema,
  lines: z.array(cartLineInputSchema).min(1).max(50),
  delivery: z
    .object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date as YYYY-MM-DD'),
      slotId: z.uuid(),
    })
    .optional(),
});
export type RepriceOrderInput = z.infer<typeof repriceOrderSchema>;
