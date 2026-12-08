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
  | { type: 'FAQ'; heading: string | null; items: Array<{ question: string; answer: string }> };

export interface Filters {
  attributes: Array<{
    key: string;
    values: Array<{ key: string; label: string; colorHex: string | null }>;
  }>;
}
