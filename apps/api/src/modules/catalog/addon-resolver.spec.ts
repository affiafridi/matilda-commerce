import { type AssignmentRow, type ProductReach, placeGroups } from './addon-resolver';

const product = (over: Partial<ProductReach> = {}): ProductReach => ({
  id: 'p1',
  categoryIds: new Set(['roses', 'flowers']),
  collectionIds: new Set(['eid']),
  privateGroups: [],
  ...over,
});
const shared = (id: string, over: { sortOrder?: number; browsable?: boolean } = {}) => ({
  id,
  key: id,
  sortOrder: over.sortOrder ?? 0,
  browsable: over.browsable ?? false,
});
const assign = (over: Partial<AssignmentRow> & { groupId: string }): AssignmentRow => ({
  scope: 'BRAND',
  categoryId: null,
  collectionId: null,
  productId: null,
  effect: 'SHOW',
  sortOrder: 0,
  ...over,
});

describe('placeGroups', () => {
  it('puts the more specific reach first: product, then collection or category, then brand', () => {
    const out = placeGroups(
      product(),
      [shared('cards'), shared('eid-set'), shared('roses-set'), shared('mine')],
      [
        assign({ groupId: 'cards' }),
        assign({ groupId: 'eid-set', scope: 'COLLECTION', collectionId: 'eid' }),
        assign({ groupId: 'roses-set', scope: 'CATEGORY', categoryId: 'flowers' }),
        assign({ groupId: 'mine', scope: 'PRODUCT', productId: 'p1' }),
      ],
    );
    expect(out.map((g) => [g.groupId, g.level])).toEqual([
      ['mine', 'PRODUCT'],
      ['eid-set', 'COLLECTION'],
      ['roses-set', 'CATEGORY'],
      ['cards', 'BRAND'],
    ]);
  });

  it('does not offer a group assigned to a different category or collection', () => {
    const out = placeGroups(
      product(),
      [shared('cake-set')],
      [assign({ groupId: 'cake-set', scope: 'CATEGORY', categoryId: 'cakes' })],
    );
    expect(out).toEqual([]);
  });

  it('lets a product hide a group that its category or the brand assigns', () => {
    const out = placeGroups(
      product(),
      [shared('balloons')],
      [
        assign({ groupId: 'balloons' }),
        assign({ groupId: 'balloons', scope: 'PRODUCT', productId: 'p1', effect: 'HIDE' }),
      ],
    );
    expect(out).toEqual([]);
  });

  it('lets a product show a group that the brand hides, since the specific reach wins', () => {
    const out = placeGroups(
      product(),
      [shared('g')],
      [
        assign({ groupId: 'g', effect: 'HIDE' }),
        assign({ groupId: 'g', scope: 'PRODUCT', productId: 'p1' }),
      ],
    );
    expect(out.map((g) => g.level)).toEqual(['PRODUCT']);
  });

  it('hides on a tie between a category and a collection', () => {
    const out = placeGroups(
      product(),
      [shared('g')],
      [
        assign({ groupId: 'g', scope: 'CATEGORY', categoryId: 'roses' }),
        assign({ groupId: 'g', scope: 'COLLECTION', collectionId: 'eid', effect: 'HIDE' }),
      ],
    );
    expect(out).toEqual([]);
  });

  it('orders sets of the same reach by their assignment order, then the group order', () => {
    const out = placeGroups(
      product(),
      [shared('a', { sortOrder: 5 }), shared('b', { sortOrder: 1 }), shared('c', { sortOrder: 9 })],
      [
        assign({ groupId: 'a', scope: 'COLLECTION', collectionId: 'eid', sortOrder: 2 }),
        assign({ groupId: 'b', scope: 'COLLECTION', collectionId: 'eid', sortOrder: 2 }),
        assign({ groupId: 'c', scope: 'COLLECTION', collectionId: 'eid', sortOrder: 1 }),
      ],
    );
    expect(out.map((g) => g.groupId)).toEqual(['c', 'b', 'a']);
  });

  it('offers browsable groups last and unmatched; a hidden browsable group stays hidden', () => {
    const out = placeGroups(
      product(),
      [
        shared('cards'),
        shared('candles', { browsable: true }),
        shared('wine', { browsable: true }),
      ],
      [
        assign({ groupId: 'cards' }),
        assign({ groupId: 'wine', scope: 'PRODUCT', productId: 'p1', effect: 'HIDE' }),
      ],
    );
    expect(out).toEqual([
      { groupId: 'cards', level: 'BRAND', matched: true },
      { groupId: 'candles', level: 'BROWSE', matched: false },
    ]);
  });

  it('does not offer a shared group that is not browsable and not assigned', () => {
    expect(placeGroups(product(), [shared('lonely')], [])).toEqual([]);
  });

  it("keeps a product's private groups first", () => {
    const out = placeGroups(
      product({ privateGroups: [{ id: 'own', key: 'own', sortOrder: 0 }] }),
      [shared('cards')],
      [assign({ groupId: 'cards' })],
    );
    expect(out.map((g) => g.groupId)).toEqual(['own', 'cards']);
  });
});
