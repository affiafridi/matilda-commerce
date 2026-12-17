import type { Metadata } from 'next';
import { getStore } from '@/lib/server';
import { themeOf } from '@/themes';
import type { matildaFlower, Text } from '@/themes/matilda-flower';

/**
 * The tab title of a page that has no SEO record of its own, in the shopper's language (a screen
 * reader announces it on arrival). None of these pages belongs in a search engine.
 */
export const titled =
  (pick: (theme: typeof matildaFlower) => Text, extra: Metadata = {}) =>
  async ({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> => {
    const { theme, say } = themeOf(await getStore((await params).lang));
    return {
      ...(theme && { title: say(pick(theme)) }),
      robots: { index: false, follow: false },
      ...extra,
    };
  };
