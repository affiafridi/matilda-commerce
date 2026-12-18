import { field, formatMinor, label, tableOf, toCsv } from './csv';
import { addressText } from './exports.service';

describe('CSV exports', () => {
  it('writes money in the currency’s normal units without floating point', () => {
    expect(formatMinor(12345, 'AED')).toBe('123.45');
    expect(formatMinor(-5, 'AED')).toBe('-0.05');
    expect(formatMinor(0, 'AED')).toBe('0.00');
    expect(formatMinor(1234, 'JPY')).toBe('1234');
    expect(formatMinor(12345, 'KWD')).toBe('12.345');
  });

  it('quotes fields that need it and makes formulas harmless', () => {
    expect(field('plain')).toBe('plain');
    expect(field('a,b')).toBe('"a,b"');
    expect(field('say "hi"')).toBe('"say ""hi"""');
    expect(field('two\nlines')).toBe('"two\nlines"');
    expect(field('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(field('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(field('-12.50')).toBe('-12.50');
    expect(field('+971500000000')).toBe('+971500000000');
    expect(field('+971 50 123 4567')).toBe('+971 50 123 4567');
    expect(field('+1+cmd|calc')).toBe("'+1+cmd|calc");
    expect(field('-2+3')).toBe("'-2+3");
    expect(field(null)).toBe('');
    expect(field(3)).toBe('3');
  });

  it('starts with a byte order mark and uses CRLF, so Excel reads Arabic text', () => {
    const csv = toCsv({
      columns: [
        { key: 'name', label: 'Name' },
        { key: 'n', label: 'Orders' },
      ],
      rows: [{ name: 'ورد', n: 2 }],
    });
    expect(csv).toBe('﻿Name,Orders\r\nورد,2\r\n');
  });

  it('turns report rows into columns, with money in normal units', () => {
    expect(label('averageOrderMinor')).toBe('Average order');
    const table = tableOf([
      { day: '2026-12-01', currencyCode: 'AED', orders: 2, totalMinor: 2500, byStatus: { NEW: 1 } },
      { day: '2026-12-02', currencyCode: 'AED', orders: 1, totalMinor: 100, extra: ['a', 'b'] },
    ]);
    expect(table.columns.map((c) => c.label)).toEqual([
      'Day',
      'Currency code',
      'Orders',
      'Total',
      'By status: NEW',
      'Extra',
    ]);
    expect(table.rows[0]).toMatchObject({ totalMinor: '25.00', 'byStatus.NEW': 1 });
    expect(table.rows[1]).toMatchObject({ totalMinor: '1.00', extra: 'a; b' });
  });

  it('writes an address as one line', () => {
    expect(
      addressText({ line1: 'Villa 3', area: 'Jumeirah', city: 'Dubai', geo: { lat: 1 } }),
    ).toBe('Villa 3, Jumeirah, Dubai');
    expect(addressText(null)).toBe('');
  });
});
