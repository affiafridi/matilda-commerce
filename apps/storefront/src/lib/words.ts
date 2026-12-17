import { themeOf } from '@/themes';
import type { Store } from './server';
import type { Text } from '@/themes/matilda-flower';

/** The words the product page and the cart windows show, in the page's language. */
export function buyWords(store: Store) {
  const { theme, say } = themeOf(store);
  if (!theme) return null;
  const word = (key: keyof typeof theme.text) => say(theme.text[key]);
  return {
    size: word('size'),
    stems: word('stems'),
    quantity: word('quantity'),
    less: word('less'),
    more: word('moreOne'),
    addToCart: word('addToCart'),
    added: word('added'),
    failed: word('addFailed'),
    notOnline: word('notOnline'),
    special: word('special'),
    all: word('all'),
    forThis: word('forThis'),
    moreExtras: word('moreExtras'),
    searchExtras: word('searchExtras'),
    noExtras: word('noExtras'),
    add: word('add'),
    next: word('proceed'),
    changeSize: word('changeSize'),
    close: word('close'),
    details: word('details'),
    options: word('options'),
    cardMessage: word('cardMessage'),
    addNote: word('addNote'),
    ideas: theme.messageIdeas.map(say),
    viewCart: word('viewCart'),
  };
}

export type BuyWords = NonNullable<ReturnType<typeof buyWords>>;

/** The words of the cart page and the mini cart. */
export function cartWords(store: Store) {
  const { theme, say } = themeOf(store);
  if (!theme) return null;
  const word = (key: keyof typeof theme.text) => say(theme.text[key]);
  return {
    viewCart: word('viewCart'),
    yourCart: word('yourCart'),
    subtotal: word('subtotal'),
    total: word('total'),
    delivery: word('delivery'),
    atCheckout: word('atCheckout'),
    checkout: word('checkout'),
    giftCode: word('giftCode'),
    discount: word('discount'),
    apply: word('apply'),
    codeOk: word('codeOk'),
    codeBad: word('codeBad'),
    securePayment: word('securePayment'),
    extra: word('extra'),
    removeLine: word('removeLine'),
    edit: word('edit'),
    removed: word('removed'),
    undo: word('undo'),
    oneItem: word('oneItem'),
    manyItems: word('manyItems'),
    emptyCart: word('emptyCart'),
    startShopping: word('startShopping'),
    qty: word('qty'),
    gone: word('gone'),
    summary: word('summary'),
    failedChange: word('failedChange'),
    extras: word('extras'),
    addOn: word('addOn'),
    stems: word('stems'),
    close: word('close'),
    less: word('less'),
    moreOne: word('moreOne'),
    quantity: word('quantity'),
  };
}

export type CartWords = NonNullable<ReturnType<typeof cartWords>>;

/** The words of the checkout page. */
export function checkoutWords(store: Store) {
  const { theme, say } = themeOf(store);
  if (!theme) return null;
  const entries = Object.entries(theme.checkout).map(([key, value]) => [key, say(value)]);
  return Object.fromEntries(entries) as Record<keyof typeof theme.checkout, string>;
}

export type CheckoutWords = NonNullable<ReturnType<typeof checkoutWords>>;

/** The words and photographs of the sign-in, sign-up and password screens. */
export function accountWords(store: Store) {
  const { theme, say } = themeOf(store);
  if (!theme) return null;
  const link = (list: Array<[Text, string]>, slug: string) => {
    const found = list.find(([, path]) => path.endsWith(`/${slug}`));
    return found ? { label: say(found[0]), path: found[1] } : null;
  };
  const entries = Object.entries(theme.account).map(([key, value]) => [key, say(value)]);
  return {
    words: Object.fromEntries(entries) as Record<keyof typeof theme.account, string>,
    photos: theme.accountPhotos,
    privacy: link(theme.legal, 'privacy'),
    terms: link(theme.legal, 'terms'),
  };
}

export type AccountWords = NonNullable<ReturnType<typeof accountWords>>;

/** The words of the signed-in account area, with the order and delivery words it shares with checkout. */
export function meWords(store: Store) {
  const { theme, say } = themeOf(store);
  if (!theme) return null;
  const entries = Object.entries(theme.me).map(([key, value]) => [key, say(value)]);
  return {
    me: Object.fromEntries(entries) as Record<keyof typeof theme.me, string>,
    shared: checkoutWords(store) as NonNullable<ReturnType<typeof checkoutWords>>,
  };
}

export type MeWords = NonNullable<ReturnType<typeof meWords>>;
