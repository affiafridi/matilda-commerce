import type { Store } from '@/lib/server';
import { matildaFlower, type Text, type Theme } from './matilda-flower';

const THEMES: Record<string, Theme> = { 'matilda-flower': matildaFlower };

/** The design of this brand, and a reader for its text in the visitor's language. */
export function themeOf(store: Store) {
  const theme = THEMES[store.brand.themeKey] ?? null;
  const say = (text: Text) => (store.language.code === 'ar' ? text.ar : text.en);
  return { theme, say };
}
