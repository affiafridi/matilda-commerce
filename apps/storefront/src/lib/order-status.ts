import { stageOf } from './order-stage';
import type { MeWords } from './words';

/** What to say about an order, and how to mark it: 'live' on the way, 'bad' cancelled. */
export function statusOf(
  order: { status: string; fulfillmentStatus: string },
  words: MeWords,
): { label: string; mark: '' | 'live' | 'bad' } {
  if (order.status === 'CANCELLED') return { label: words.me.stCancel, mark: 'bad' };
  const stage = stageOf(order);
  if (stage === 3) return { label: words.me.stDone, mark: '' };
  if (stage === 2) return { label: words.me.stWay, mark: 'live' };
  return { label: stage === 1 ? words.shared.arranging : words.shared.received, mark: '' };
}
