import { XML_HEADER, element } from '../xml';

/** One line of a Google Merchant Center feed. A variation is its own item inside a group. */
export interface FeedItem {
  id: string;
  groupId: string | null;
  title: string;
  description: string;
  link: string;
  imageLink: string;
  additionalImages: string[];
  inStock: boolean;
  /** Such as `125.00 AED`. */
  price: string;
  salePrice: string | null;
  brand: string;
}

/** What a product still lacks before Google accepts it. */
export const FEED_PROBLEMS = ['title', 'description', 'link', 'image_link', 'price'] as const;
export type FeedProblem = (typeof FEED_PROBLEMS)[number];

export type FeedCandidate = Omit<
  FeedItem,
  'title' | 'description' | 'link' | 'imageLink' | 'price'
> & {
  title: string | null;
  description: string | null;
  link: string | null;
  imageLink: string | null;
  price: string | null;
};

const LIMITS = { title: 150, description: 5000 } as const;
const cut = (value: string, length: number) => [...value].slice(0, length).join('');

/** The item as it can be listed, or the fields it is missing. */
export function checkFeedItem(
  candidate: FeedCandidate,
): { item: FeedItem } | { missing: FeedProblem[] } {
  const { title, description, link, imageLink, price } = candidate;
  const absolute = (url: string | null) => !!url && url.startsWith('https://');
  const missing: FeedProblem[] = [];
  if (!title?.trim()) missing.push('title');
  if (!description?.trim()) missing.push('description');
  if (!absolute(link)) missing.push('link');
  if (!absolute(imageLink)) missing.push('image_link');
  if (!price) missing.push('price');
  if (missing.length > 0) return { missing };
  return {
    item: {
      ...candidate,
      title: cut(title!.trim(), LIMITS.title),
      description: cut(description!.trim(), LIMITS.description),
      link: link!,
      imageLink: imageLink!,
      price: price!,
    },
  };
}

function itemXml(i: FeedItem): string {
  return [
    '<item>',
    element('g:id', i.id),
    i.groupId ? element('g:item_group_id', i.groupId) : '',
    element('g:title', i.title),
    element('g:description', i.description),
    element('g:link', i.link),
    element('g:image_link', i.imageLink),
    ...i.additionalImages.slice(0, 10).map((url) => element('g:additional_image_link', url)),
    element('g:availability', i.inStock ? 'in_stock' : 'out_of_stock'),
    element('g:price', i.price),
    i.salePrice ? element('g:sale_price', i.salePrice) : '',
    element('g:brand', i.brand),
    element('g:condition', 'new'),
    // Our own goods carry no barcode or maker's part number.
    element('g:identifier_exists', 'no'),
    '</item>',
  ].join('');
}

export function googleFeed(
  channel: { title: string; link: string; description: string },
  items: readonly FeedItem[],
): string {
  return [
    `${XML_HEADER}<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">`,
    '<channel>',
    element('title', channel.title),
    element('link', channel.link),
    element('description', channel.description),
    ...items.map(itemXml),
    '</channel>',
    '</rss>',
    '',
  ].join('\n');
}
