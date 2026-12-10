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
  /** The shop's name; always filled in. */
  'brandName',
  /** A one-time link; only account emails carry one, and it is never stored. */
  'link',
  /** How long the link works, as words ("1 hour"). */
  'expires',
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
  STAFF_NEW_ORDER: {
    subject: 'New order {{orderNumber}}',
    body: 'A new order {{orderNumber}} from {{customerName}} was confirmed.\nTotal: {{total}}\nDelivery: {{deliveryDate}}',
  },
  STAFF_ORDER_CANCELLED: {
    subject: 'Order {{orderNumber}} was cancelled',
    body: 'Order {{orderNumber}} from {{customerName}} was cancelled.\nReason: {{reason}}',
  },
  STAFF_PAYMENT_FAILED: {
    subject: 'Payment failed for order {{orderNumber}}',
    body: 'The online payment for order {{orderNumber}} from {{customerName}} did not go through.\nTotal: {{total}}',
  },
  STAFF_REFUND_REQUESTED: {
    subject: 'Refund requested for order {{orderNumber}}',
    body: 'A refund of {{amount}} was requested for order {{orderNumber}} from {{customerName}}.\nReason: {{reason}}',
  },
  ACCOUNT_VERIFY_EMAIL: {
    subject: 'Confirm your email address',
    body: 'Hello {{customerName}},\nthank you for creating an account with {{brandName}}. Please confirm your email address within {{expires}}.\n[Confirm my email]({{link}})\nIf you did not create this account, you can ignore this email.',
  },
  ACCOUNT_ALREADY_EXISTS: {
    subject: 'You already have an account',
    body: 'An account with this email already exists at {{brandName}}. Sign in, or choose a new password if you forgot it.\n[Reset my password]({{link}})',
  },
  ACCOUNT_WELCOME: {
    subject: 'Welcome to {{brandName}}',
    body: 'Hello {{customerName}},\nyour email is confirmed and your account is ready. You can follow your orders and save your addresses.\n[Go to my account]({{link}})',
  },
  ACCOUNT_PASSWORD_RESET: {
    subject: 'Reset your password',
    body: 'Hello,\nwe received a request to reset your {{brandName}} password. The link works for {{expires}}.\n[Choose a new password]({{link}})\nIf you did not ask for this, you can ignore this email; your password stays the same.',
  },
  ACCOUNT_PASSWORD_CHANGED: {
    subject: 'Your password was changed',
    body: 'Hello {{customerName}},\nthe password of your {{brandName}} account was just changed. If this was not you, choose "Forgot password" on the sign-in page right away.',
  },
  ACCOUNT_DELETION_REQUESTED: {
    subject: 'Your account will be deleted',
    body: 'Hello {{customerName}},\nwe received your request to delete your {{brandName}} account. It will be removed and you have been signed out everywhere. Orders already placed are kept for our records.',
  },
  STAFF_INVITE: {
    subject: 'You have been invited to {{brandName}} admin',
    body: 'Hello,\nyou have been invited to the {{brandName}} admin. Set your password within {{expires}}.\n[Set my password]({{link}})',
  },
  STAFF_PASSWORD_RESET: {
    subject: 'Reset your admin password',
    body: 'Hello,\nuse this link within {{expires}} to choose a new password for the {{brandName}} admin.\n[Choose a new password]({{link}})\nIf you did not ask for this, ignore this email.',
  },
};

/** Arabic wording for the same events, used for customers whose language is Arabic. */
export const DEFAULT_TEMPLATES_AR: Partial<Record<NotificationEvent, TemplateText>> = {
  ORDER_CONFIRMED: {
    subject: 'تم تأكيد الطلب {{orderNumber}}',
    body: 'مرحباً {{customerName}}، تم تأكيد طلبك {{orderNumber}}. الإجمالي: {{total}}.',
  },
  PAYMENT_RECEIVED: {
    subject: 'تم استلام الدفع للطلب {{orderNumber}}',
    body: 'مرحباً {{customerName}}، استلمنا دفعتك للطلب {{orderNumber}}.',
  },
  PAYMENT_FAILED: {
    subject: 'مشكلة في دفع الطلب {{orderNumber}}',
    body: 'مرحباً {{customerName}}، لم تتم عملية الدفع للطلب {{orderNumber}}. يرجى المحاولة مرة أخرى.',
  },
  ORDER_CANCELLED: {
    subject: 'تم إلغاء الطلب {{orderNumber}}',
    body: 'مرحباً {{customerName}}، تم إلغاء طلبك {{orderNumber}}.',
  },
  PRODUCTION_STARTED: {
    subject: 'بدأنا تجهيز الطلب {{orderNumber}}',
    body: 'مرحباً {{customerName}}، بدأنا تجهيز طلبك {{orderNumber}}.',
  },
  ORDER_READY: {
    subject: 'الطلب {{orderNumber}} جاهز',
    body: 'مرحباً {{customerName}}، طلبك {{orderNumber}} جاهز.',
  },
  OUT_FOR_DELIVERY: {
    subject: 'الطلب {{orderNumber}} في الطريق إليك',
    body: 'مرحباً {{customerName}}، طلبك {{orderNumber}} خرج للتوصيل بتاريخ {{deliveryDate}}.',
  },
  ORDER_DELIVERED: {
    subject: 'تم توصيل الطلب {{orderNumber}}',
    body: 'مرحباً {{customerName}}، تم توصيل طلبك {{orderNumber}}. شكراً لك.',
  },
  DELIVERY_FAILED: {
    subject: 'تعذر توصيل الطلب {{orderNumber}}',
    body: 'مرحباً {{customerName}}، تعذر توصيل طلبك {{orderNumber}}. سنتواصل معك.',
  },
  REFUND_REQUESTED: {
    subject: 'طلب استرداد للطلب {{orderNumber}}',
    body: 'مرحباً {{customerName}}، تم تقديم طلب استرداد بمبلغ {{amount}} للطلب {{orderNumber}}.',
  },
  REFUND_COMPLETED: {
    subject: 'استرداد الطلب {{orderNumber}}',
    body: 'مرحباً {{customerName}}، تم استرداد مبلغ {{amount}} للطلب {{orderNumber}}.',
  },
  DOCUMENT_ISSUED: {
    subject: 'مستند الطلب {{orderNumber}}',
    body: 'مرحباً {{customerName}}، أصبح مستند الطلب {{orderNumber}} متاحاً.',
  },
  ACCOUNT_VERIFY_EMAIL: {
    subject: 'أكّد بريدك الإلكتروني',
    body: 'مرحباً {{customerName}}،\nشكراً لإنشاء حساب في {{brandName}}. يرجى تأكيد بريدك الإلكتروني خلال {{expires}}.\n[تأكيد بريدي]({{link}})\nإذا لم تقم بإنشاء هذا الحساب فيمكنك تجاهل هذه الرسالة.',
  },
  ACCOUNT_ALREADY_EXISTS: {
    subject: 'لديك حساب بالفعل',
    body: 'يوجد حساب بهذا البريد في {{brandName}}. سجّل الدخول، أو اختر كلمة مرور جديدة إن نسيتها.\n[إعادة تعيين كلمة المرور]({{link}})',
  },
  ACCOUNT_WELCOME: {
    subject: 'مرحباً بك في {{brandName}}',
    body: 'مرحباً {{customerName}}،\nتم تأكيد بريدك وأصبح حسابك جاهزاً. يمكنك متابعة طلباتك وحفظ عناوينك.\n[الذهاب إلى حسابي]({{link}})',
  },
  ACCOUNT_PASSWORD_RESET: {
    subject: 'إعادة تعيين كلمة المرور',
    body: 'مرحباً،\nتلقينا طلباً لإعادة تعيين كلمة مرور حسابك في {{brandName}}. الرابط صالح لمدة {{expires}}.\n[اختيار كلمة مرور جديدة]({{link}})\nإذا لم تطلب ذلك فتجاهل هذه الرسالة وستبقى كلمة مرورك كما هي.',
  },
  ACCOUNT_PASSWORD_CHANGED: {
    subject: 'تم تغيير كلمة المرور',
    body: 'مرحباً {{customerName}}،\nتم تغيير كلمة مرور حسابك في {{brandName}} للتو. إذا لم تكن أنت فاختر "نسيت كلمة المرور" في صفحة تسجيل الدخول فوراً.',
  },
  ACCOUNT_DELETION_REQUESTED: {
    subject: 'سيتم حذف حسابك',
    body: 'مرحباً {{customerName}}،\nاستلمنا طلبك بحذف حسابك في {{brandName}}. سيتم حذفه وتم تسجيل خروجك من كل الأجهزة. الطلبات السابقة تبقى محفوظة في سجلاتنا.',
  },
};

/** True when the built-in wording exists in this language itself (not only in English). */
export const hasDefault = (event: NotificationEvent, language: string): boolean =>
  language === 'ar' ? DEFAULT_TEMPLATES_AR[event] !== undefined : true;

/** The built-in wording for an event in a language (English when there is no translation). */
export const defaultText = (event: NotificationEvent, language: string): TemplateText =>
  (language === 'ar' ? DEFAULT_TEMPLATES_AR[event] : undefined) ?? DEFAULT_TEMPLATES[event];

/** Fake-looking but obviously sample values for the admin preview; never real customer data. */
export const PREVIEW_VALUES: Required<TemplateValues> = {
  customerName: 'Sample Customer',
  orderNumber: 'ORD-000123',
  total: 'AED 250.00',
  deliveryDate: '2031-06-15',
  amount: 'AED 50.00',
  reason: 'Sample reason',
  brandName: 'Your shop',
  link: 'https://example.com/account/verify-email?token=sample',
  expires: '1 hour',
};
