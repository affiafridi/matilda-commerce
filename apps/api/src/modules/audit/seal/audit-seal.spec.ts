import {
  GENESIS,
  auditLine,
  canonicalJson,
  compareLines,
  daysToSeal,
  exportText,
  sealOf,
  sha256,
} from './audit-seal';

describe('audit seal', () => {
  it('writes the same text for the same data, whatever the key order', () => {
    expect(canonicalJson({ b: 1, a: { d: [1, { f: 2, e: 3 }], c: null } })).toBe(
      '{"a":{"c":null,"d":[1,{"e":3,"f":2}]},"b":1}',
    );
    expect(canonicalJson({ a: undefined, b: 10n, c: new Date('2026-12-25T10:00:00Z') })).toBe(
      '{"b":"10","c":"2026-12-25T10:00:00.000Z"}',
    );
  });

  it('turns an entry into one line with every column', () => {
    const line = auditLine({
      id: 7n,
      occurredAt: new Date('2026-12-25T10:00:00Z'),
      actorType: 'STAFF',
      actorId: null,
      brandId: null,
      marketId: null,
      branchId: null,
      action: 'role.create',
      targetType: 'role',
      targetId: 'r1',
      outcome: 'SUCCESS',
      before: null,
      after: { name: 'Florist' },
      ip: null,
      userAgent: null,
      requestId: null,
    });
    expect(line).not.toContain('\n');
    expect(JSON.parse(line)).toMatchObject({
      id: '7',
      action: 'role.create',
      after: { name: 'Florist' },
    });
  });

  it('chains each day to the one before, so changing any day changes every later seal', () => {
    const day1 = sealOf('2026-12-24', 2, sha256('a\nb\n'), GENESIS);
    const day2 = sealOf('2026-12-25', 0, sha256(''), day1);
    const tampered1 = sealOf('2026-12-24', 2, sha256('a\nB\n'), GENESIS);
    expect(day1).toMatch(/^[0-9a-f]{64}$/);
    expect(tampered1).not.toBe(day1);
    expect(sealOf('2026-12-25', 0, sha256(''), tampered1)).not.toBe(day2);
    expect(exportText([])).toBe('');
    expect(exportText(['a', 'b'])).toBe('a\nb\n');
  });

  it('seals only days that are over, with half an hour to spare', () => {
    expect(daysToSeal('2026-12-24', new Date('2026-12-26T00:29:00Z'))).toEqual(['2026-12-24']);
    expect(daysToSeal('2026-12-24', new Date('2026-12-26T00:30:00Z'))).toEqual([
      '2026-12-24',
      '2026-12-25',
    ]);
    expect(daysToSeal('2026-12-26', new Date('2026-12-26T12:00:00Z'))).toEqual([]);
  });

  it('names the changed, removed and added entries', () => {
    const sealed = ['{"id":"1","x":1}', '{"id":"2","x":2}', '{"id":"3","x":3}'];
    const now = ['{"id":"1","x":1}', '{"id":"2","x":20}', '{"id":"4","x":4}'];
    expect(compareLines(sealed, now)).toEqual({ changed: ['2'], missing: ['3'], added: ['4'] });
  });
});
