import type { Variation } from '@/lib/types';
import type { BuyWords } from '@/lib/words';

/** "15 stems", or the chosen values joined when a product varies by several things. */
export const variationLabel = (v: Variation, words: Pick<BuyWords, 'stems'>) =>
  v.choices
    .map((c) => (c.attribute === 'stems' ? `${c.valueLabel} ${words.stems}` : c.valueLabel))
    .join(' · ');
