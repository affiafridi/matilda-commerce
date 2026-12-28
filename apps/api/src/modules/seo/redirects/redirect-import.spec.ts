import { parseCsv, planImport } from './redirect-import';

const head = 'old_address,type,match,new_address,old_title,old_canonical,note';

describe('redirect map import', () => {
  it('reads quoted fields with commas, quotes and line breaks', () => {
    expect(parseCsv('a,"b, c","say ""hi""\nthere"\r\nd,e,f\n')).toEqual([
      ['a', 'b, c', 'say "hi"\nthere'],
      ['d', 'e', 'f'],
    ]);
  });

  it('loads exact, proposed and approved rows and leaves the rest out', () => {
    const plan = planImport(
      [
        head,
        '/product/rose/,product,exact,/en/product/rose,"Rose, red",,',
        '/pink/,colour,proposed,/en/flowers?attr=colour:pink,Pink,,',
        '/aries/,zodiac,approved,/en/collections/signature,Aries,,',
        '/leo/,zodiac,review,/en/flowers,Leo,,',
        '/2024/,palette,skip,/en/flowers,2024,,',
        '/,page,exact,/,Home,,',
      ].join('\n'),
    );
    expect(plan.load).toEqual([
      { fromPath: '/product/rose', to: '/en/product/rose' },
      { fromPath: '/pink', to: '/en/flowers?attr=colour:pink' },
      { fromPath: '/aries', to: '/en/collections/signature' },
    ]);
    expect(plan.skipped.map((s) => s.reason)).toEqual([
      'still to be decided',
      'marked skip',
      'the home page needs no redirect',
    ]);
    expect(plan.invalid).toEqual([]);
  });

  it('refuses bad addresses and the same old address sent two places', () => {
    const plan = planImport(
      [
        head,
        'no-slash,page,exact,/en/a,,,',
        '/a/,page,exact,/en/a,,,',
        '/a,page,exact,/en/b,,,',
      ].join('\n'),
    );
    expect(plan.invalid.map((i) => i.line)).toEqual([2, 4]);
    expect(() => planImport('a,b\n1,2')).toThrow('old_address');
  });
});
