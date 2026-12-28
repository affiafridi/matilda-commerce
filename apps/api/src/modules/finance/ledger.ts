import { MANUAL_MONEY_METHODS, type MoneyMethod } from '@matilda/validation';

/**
 * How money moved, from the payment it belongs to: card payments through the online provider are
 * ONLINE_CARD, cash on delivery is CASH, and a payment staff recorded keeps the method they chose.
 * The migration's backfill uses the same rule in SQL.
 */
export function moneyMethodFor(provider: string, recorded: unknown): MoneyMethod {
  if (provider === 'CCAVENUE') return 'ONLINE_CARD';
  if (
    typeof recorded === 'string' &&
    (MANUAL_MONEY_METHODS as readonly string[]).includes(recorded)
  ) {
    return recorded as MoneyMethod;
  }
  if (provider === 'COD') return 'CASH';
  return 'OTHER';
}

/** The one key per real event, so a repeated call never records money twice. */
export const sourceKeys = {
  attempt: (id: string) => `attempt:${id}`,
  refund: (id: string) => `refund:${id}`,
  correction: (idempotencyKey: string) => `correction:${idempotencyKey}`,
} as const;
