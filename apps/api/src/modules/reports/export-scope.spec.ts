import { can, type Grant } from '../iam/authorization/scope';
import { grantsForExport, overlap } from './export-scope';

const BRAND = 'b1';
const grant = (id: string, permissions: string[], scope: Grant['scope']): Grant => ({
  assignmentId: id,
  roleId: `role-${id}`,
  permissions: new Set(permissions),
  scope,
});

describe('export scope', () => {
  it('overlaps two scopes, or finds none', () => {
    expect(overlap({ brandId: BRAND }, { brandId: BRAND, branchId: 'A' })).toEqual({
      brandId: BRAND,
      marketId: null,
      branchId: 'A',
    });
    expect(overlap({ brandId: BRAND, marketId: 'M1' }, { brandId: BRAND, marketId: 'M2' })).toBe(
      null,
    );
    expect(overlap({ brandId: BRAND }, { brandId: 'b2' })).toBe(null);
  });

  it('reads the whole brand but exports one branch: the file holds that branch only', () => {
    const grants = [
      grant('viewer', ['finance.view', 'orders.view'], { brandId: BRAND }),
      grant('exporter', ['finance.export'], { brandId: BRAND, branchId: 'A' }),
    ];
    const narrowed = grantsForExport(grants, 'finance.view', 'finance.export');
    expect(can(narrowed, 'finance.view', { brandId: BRAND, branchId: 'A' })).toBe(true);
    expect(can(narrowed, 'finance.view', { brandId: BRAND, branchId: 'B' })).toBe(false);
    expect(can(narrowed, 'finance.view', { brandId: BRAND })).toBe(false);
    // Other permissions are left as they were.
    expect(can(narrowed, 'orders.view', { brandId: BRAND, branchId: 'B' })).toBe(true);
  });

  it('exports the whole brand but reads one market: the file holds that market only', () => {
    const grants = [
      grant('viewer', ['reports.view'], { brandId: BRAND, marketId: 'M1' }),
      grant('exporter', ['finance.export'], { brandId: BRAND }),
    ];
    const narrowed = grantsForExport(grants, 'reports.view', 'finance.export');
    expect(can(narrowed, 'reports.view', { brandId: BRAND, marketId: 'M1' })).toBe(true);
    expect(can(narrowed, 'reports.view', { brandId: BRAND, marketId: 'M2' })).toBe(false);
  });

  it('gives nothing to read where the two never meet', () => {
    const grants = [
      grant('viewer', ['finance.view'], { brandId: BRAND, branchId: 'A' }),
      grant('exporter', ['finance.export'], { brandId: BRAND, branchId: 'B' }),
    ];
    const narrowed = grantsForExport(grants, 'finance.view', 'finance.export');
    expect(narrowed.some((g) => g.permissions.has('finance.view'))).toBe(false);
  });
});
