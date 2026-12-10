/**
 * Add-on groups that hold written cards (the admin names each group with a key, here "cards").
 * When a cart holds an add-on from one of these groups, checkout asks what to write on the card.
 * An order note is separate: it is free and always offered.
 */
export const CARD_ADDON_GROUPS = ['cards', 'card', 'greeting-cards'];

/** Where the product page keeps the shopper's note until checkout. */
export const NOTE_KEY = 'mf-order-note';
