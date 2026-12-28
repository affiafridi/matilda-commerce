import type { Grant, Scope } from '../iam/authorization/scope';

const DIMENSIONS = ['brandId', 'marketId', 'branchId'] as const;

/** Where two grant scopes overlap, or null when they cannot (two different markets, say). */
export function overlap(a: Scope, b: Scope): Scope | null {
  const out: Scope = {};
  for (const d of DIMENSIONS) {
    const x = a[d] ?? null;
    const y = b[d] ?? null;
    if (x && y && x !== y) return null;
    out[d] = x ?? y;
  }
  return out;
}

/**
 * The grants an export file is built with: the right to read what it contains (`read`) only where
 * the person may also export (`exported`). Someone who views the whole brand but exports one branch
 * gets a file of that branch, never the brand. Every other permission is left as it was.
 */
export function grantsForExport(grants: readonly Grant[], read: string, exported: string): Grant[] {
  const readers = grants.filter((g) => g.permissions.has(read));
  const exporters = grants.filter((g) => g.permissions.has(exported));
  const rest = grants.map((g) => {
    if (!g.permissions.has(read)) return g;
    const permissions = new Set(g.permissions);
    permissions.delete(read);
    return { ...g, permissions };
  });
  const narrowed: Grant[] = [];
  for (const r of readers) {
    for (const e of exporters) {
      const scope = overlap(r.scope, e.scope);
      if (scope) {
        narrowed.push({
          assignmentId: `${r.assignmentId}+${e.assignmentId}`,
          roleId: r.roleId,
          permissions: new Set([read]),
          scope,
        });
      }
    }
  }
  return [...rest, ...narrowed];
}
