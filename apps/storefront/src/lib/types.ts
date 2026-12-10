/** Shapes of the public API responses the storefront reads. */
export interface Picture {
  width: number | null;
  height: number | null;
  alt: string;
  urls: Partial<Record<'thumbnail' | 'medium' | 'large', string>>;
}

export interface ProductCard {
  id: string;
  slug: string;
  name: string;
  price: { currency: string; display: string; from: boolean; onSale: boolean };
  image: Picture | null;
  /** List responses only: up to four photos, and how many sizes can be chosen. */
  images?: Picture[];
  options?: number;
}

export interface Money {
  currency: string;
  amount: number;
  display: string;
}

export interface Variation {
  id: string;
  price: Money;
  choices: Array<{ attribute: string; attributeLabel: string; value: string; valueLabel: string }>;
}

export interface AddonGroup {
  key: string;
  label: string;
  /** How the set reaches this product: its own and its category's or collection's come first. */
  level: 'PRODUCT' | 'COLLECTION' | 'CATEGORY' | 'BRAND' | 'BROWSE';
  /** False for sets offered only for browsing: they are never required. */
  matched: boolean;
  required: boolean;
  minSelect: number;
  maxSelect: number | null;
  items: Array<{
    id: string;
    key: string | null;
    label: string;
    maxQuantity: number;
    price: Money;
    /** Its own picture, or its product's photo; null when it has none. */
    image: { alt: string; urls: Record<string, string> } | null;
  }>;
}

export interface ProductDetail {
  id: string;
  type: 'SIMPLE' | 'VARIABLE' | 'BUNDLE';
  slug: string;
  name: string;
  shortDescription: string | null;
  description: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  price: Money & { from: boolean };
  image: Picture | null;
  images: Picture[];
  minQuantity: number;
  maxQuantity: number | null;
  categories: Array<{ slug: string; name: string }>;
  attributes: Filters['attributes'];
  variations: Variation[];
  options: Array<{ required: boolean }>;
  addons: AddonGroup[];
}

export interface Category {
  slug: string;
  name: string;
  image: Picture | null;
  children: Category[];
}

export interface Collection {
  slug: string;
  name: string;
}

export type PublicLink =
  | { kind: 'PAGE' | 'BLOG_POST' | 'CATEGORY' | 'COLLECTION' | 'PRODUCT'; slug: string }
  | { kind: 'PATH'; path: string }
  | { kind: 'EXTERNAL'; url: string };

export interface MenuEntry {
  label: string;
  link: PublicLink | null;
  children: MenuEntry[];
}

export interface Menus {
  HEADER: MenuEntry[];
  FOOTER: MenuEntry[];
  MOBILE: MenuEntry[];
}

export interface Banner {
  id: string;
  heading: string | null;
  subheading: string | null;
  linkLabel: string | null;
  image: Picture;
  link: PublicLink | null;
}

export type Section =
  | {
      type: 'HERO';
      heading: string;
      subheading: string | null;
      image: Picture;
      link: PublicLink | null;
    }
  | { type: 'BANNER_ROW'; banners: Banner[] }
  | { type: 'PRODUCT_RAIL'; heading: string; products: ProductCard[] }
  | {
      type: 'CATEGORY_TILES';
      heading: string | null;
      categories: Array<{ slug: string; name: string; image: Picture | null }>;
    }
  | { type: 'TEXT'; html: string }
  | { type: 'DELIVERY_AREAS'; heading: string | null }
  | { type: 'FAQ'; heading: string | null; items: Array<{ question: string; answer: string }> };

export interface Filters {
  price: { currency: string; min: number; max: number } | null;
  attributes: Array<{
    key: string;
    values: Array<{ key: string; label: string; colorHex: string | null }>;
  }>;
}
