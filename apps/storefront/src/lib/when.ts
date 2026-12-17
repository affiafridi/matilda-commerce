/** The delivery day and time chosen on the product page, kept for checkout. */
export const WHEN_KEY = 'mf-when';

export interface SavedWhen {
  city: string;
  date: string;
  slotId: string;
}

export function savedWhen(): SavedWhen | null {
  try {
    return JSON.parse(localStorage.getItem(WHEN_KEY) ?? 'null') as SavedWhen | null;
  } catch {
    return null;
  }
}
