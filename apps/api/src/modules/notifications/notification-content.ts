import type { NotificationEvent } from '@matilda/validation';

/**
 * The only values a template may use. Anything else is refused when a template is saved, so a
 * message can never leak a field nobody planned to send (prices of other orders, addresses, secrets).
 */
export const TEMPLATE_VARIABLES = [
  'customerName',
  'orderNumber',
  'total',
  'deliveryDate',
  'amount',
  'reason',
] as const;
export type TemplateVariable = (typeof TEMPLATE_VARIABLES)[number];
export type TemplateValues = Partial<Record<TemplateVariable, string>>;

const VARIABLE = /\{\{\s*([A-Za-z]+)\s*\}\}/g;

/** Names used in a template text that are not on the allow-list. */
export function unknownVariables(text: string): string[] {
  const allowed: readonly string[] = TEMPLATE_VARIABLES;
  const found = new Set<string>();
  for (const match of text.matchAll(VARIABLE)) {
    const name = match[1];
    if (name && !allowed.includes(name)) found.add(name);
  }
  return [...found];
}

/** Fills `{{name}}` from the values; a value that is not known renders as nothing. */
export function render(text: string, values: TemplateValues): string {
  return text.replace(VARIABLE, (_all, name: string) => {
    const value = (values as Record<string, string | undefined>)[name];
    return value ?? '';
  });
}

/** Display text for an amount in minor units (never used for calculation). */
export function formatMoney(minor: number, currency: string): string {
  const digits =
    new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
      .maximumFractionDigits ?? 2;
  return `${currency} ${(minor / 10 ** digits).toFixed(digits)}`;
}

export interface TemplateText {
  subject: string;
  body: string;
}

/**
 * Plain English wording used when a brand has not written its own template for an event. It says
 * only what the customer needs, and every brand can replace it per market and language.
 */
export const DEFAULT_TEMPLATES: Record<NotificationEvent, TemplateText> = {
  ORDER_CONFIRMED: {
    subject: 'Order {{orderNumber}} confirmed',
    body: 'Hello {{customerName}}, your order {{orderNumber}} is confirmed. Total: {{total}}.',
  },
  PAYMENT_RECEIVED: {
    subject: 'Payment received for order {{orderNumber}}',
    body: 'Hello {{customerName}}, we received your payment for order {{orderNumber}}.',
  },
  PAYMENT_FAILED: {
    subject: 'Payment problem with order {{orderNumber}}',
    body: 'Hello {{customerName}}, your payment for order {{orderNumber}} did not go through. Please try again.',
  },
  ORDER_CANCELLED: {
    subject: 'Order {{orderNumber}} cancelled',
    body: 'Hello {{customerName}}, your order {{orderNumber}} was cancelled.',
  },
  PRODUCTION_STARTED: {
    subject: 'We started preparing order {{orderNumber}}',
    body: 'Hello {{customerName}}, we have started preparing your order {{orderNumber}}.',
  },
  ORDER_READY: {
    subject: 'Order {{orderNumber}} is ready',
    body: 'Hello {{customerName}}, your order {{orderNumber}} is ready.',
  },
  OUT_FOR_DELIVERY: {
    subject: 'Order {{orderNumber}} is on its way',
    body: 'Hello {{customerName}}, your order {{orderNumber}} is out for delivery on {{deliveryDate}}.',
  },
  ORDER_DELIVERED: {
    subject: 'Order {{orderNumber}} delivered',
    body: 'Hello {{customerName}}, your order {{orderNumber}} was delivered. Thank you.',
  },
  DELIVERY_FAILED: {
    subject: 'We could not deliver order {{orderNumber}}',
    body: 'Hello {{customerName}}, we could not deliver your order {{orderNumber}}. We will contact you.',
  },
  REFUND_REQUESTED: {
    subject: 'Refund requested for order {{orderNumber}}',
    body: 'Hello {{customerName}}, a refund of {{amount}} was requested for order {{orderNumber}}.',
  },
  REFUND_COMPLETED: {
    subject: 'Refund for order {{orderNumber}}',
    body: 'Hello {{customerName}}, your refund of {{amount}} for order {{orderNumber}} has been made.',
  },
  DOCUMENT_ISSUED: {
    subject: 'Document for order {{orderNumber}}',
    body: 'Hello {{customerName}}, a document for order {{orderNumber}} is available.',
  },
};

/** Fake-looking but obviously sample values for the admin preview; never real customer data. */
export const PREVIEW_VALUES: Required<TemplateValues> = {
  customerName: 'Sample Customer',
  orderNumber: 'ORD-000123',
  total: 'AED 250.00',
  deliveryDate: '2031-06-15',
  amount: 'AED 50.00',
  reason: 'Sample reason',
};
