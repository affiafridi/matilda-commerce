import { createTranslator } from 'next-intl';
import ar from './ar.json';
import en from './en.json';

const MESSAGES = { en, ar } as const;

/** Interface text. Product and page text comes from the API in the chosen language. */
export function translator(language: string) {
  const locale = language === 'ar' ? 'ar' : 'en';
  return createTranslator({ locale, messages: MESSAGES[locale] as typeof en });
}
