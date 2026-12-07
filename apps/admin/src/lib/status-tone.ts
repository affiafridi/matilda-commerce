/** Colour family of a status word. Colour only reinforces the word, never replaces it. */
export type Tone = 'ok' | 'warn' | 'danger' | 'info' | 'off' | 'draft';

/** Tone of every status the API returns. Unknown values are shown neutral. */
export const STATUS_TONE: Readonly<Record<string, Tone>> = {
  // done or healthy
  ACTIVE: 'ok',
  PUBLISHED: 'ok',
  SUCCESS: 'ok',
  PAID: 'ok',
  CONFIRMED: 'ok',
  DELIVERED: 'ok',
  COMPLETED: 'ok',
  READY: 'ok',
  APPROVED: 'ok',
  PICKUP_READY: 'ok',
  PICKED_UP: 'ok',
  SENT: 'ok',
  // finished, no longer active
  REFUNDED: 'off',
  RETURNED: 'off',
  ARCHIVED: 'off',
  INACTIVE: 'off',
  DEACTIVATED: 'off',
  CANCELLED: 'off',
  EXPIRED: 'off',
  // not started
  DRAFT: 'draft',
  UNPAID: 'draft',
  UNASSIGNED: 'draft',
  QUEUED: 'draft',
  // waiting for someone
  INVITED: 'warn',
  DENIED: 'warn',
  PENDING: 'warn',
  PENDING_PAYMENT: 'warn',
  COD_PENDING: 'warn',
  PARTIALLY_PAID: 'warn',
  PARTIALLY_REFUNDED: 'warn',
  REQUESTED: 'warn',
  DELETION_REQUESTED: 'warn',
  ON_HOLD: 'warn',
  REWORK: 'warn',
  // moving
  SCHEDULED: 'info',
  ASSIGNED: 'info',
  IN_PROGRESS: 'info',
  IN_PREPARATION: 'info',
  QUALITY_CHECK: 'info',
  PROCESSING: 'info',
  OUT_FOR_DELIVERY: 'info',
  SENDING: 'info',
  // went wrong
  SUSPENDED: 'danger',
  FAILED: 'danger',
  FAILED_DELIVERY: 'danger',
  REJECTED: 'danger',
  DEAD: 'danger',
};

export const toneOf = (value: string): Tone => STATUS_TONE[value] ?? 'off';
