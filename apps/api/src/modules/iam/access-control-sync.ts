import type { PrismaClient } from '../../generated/prisma/client';
import { PERMISSION_CATALOG } from './permissions/catalog';
import { ROLE_TEMPLATES, SUPER_ADMIN_SYSTEM_KEY } from './permissions/role-templates';

/** Many small writes in one transaction, run at deployment: the 5 second default is too short on a busy machine. */
const SYNC_TRANSACTION = { maxWait: 10_000, timeout: 60_000 };

/**
 * Makes the database match the code: permission catalog and the 12 system roles. A system role gets
 * its default permissions only when it is first created, so edits made later in the admin are kept;
 * Super Admin is always reset to every permission. Idempotent. Must run as the OWNER role (the runtime role may not change
 * permissions or system roles). Custom roles are never touched; permissions that were removed from
 * the catalog are also removed from every role.
 */
export async function syncAccessControl(client: PrismaClient): Promise<void> {
  await client.$transaction(async (tx) => {
    for (const p of PERMISSION_CATALOG) {
      await tx.permission.upsert({
        where: { key: p.key },
        create: {
          key: p.key,
          groupName: p.group,
          description: p.description,
          isSensitive: p.sensitive,
        },
        update: { groupName: p.group, description: p.description, isSensitive: p.sensitive },
      });
    }

    for (const t of ROLE_TEMPLATES) {
      const existing = await tx.role.findUnique({ where: { systemKey: t.systemKey } });
      const role =
        existing ??
        (await tx.role.create({
          data: {
            name: t.name,
            description: t.description,
            kind: 'SYSTEM',
            systemKey: t.systemKey,
            isLocked: t.systemKey === SUPER_ADMIN_SYSTEM_KEY,
          },
        }));
      // Only Super Admin is locked (always every permission); the flag, not the name, is what the app checks.
      const locked = t.systemKey === SUPER_ADMIN_SYSTEM_KEY;
      if (role.isLocked !== locked) {
        await tx.role.update({ where: { id: role.id }, data: { isLocked: locked } });
      }
      // Edited roles keep their edits; only Super Admin follows the code.
      if (existing && t.systemKey !== SUPER_ADMIN_SYSTEM_KEY) continue;
      await tx.rolePermission.deleteMany({
        where: { roleId: role.id, permissionKey: { notIn: [...t.permissions] } },
      });
      await tx.rolePermission.createMany({
        data: t.permissions.map((permissionKey) => ({ roleId: role.id, permissionKey })),
        skipDuplicates: true,
      });
    }

    const keys = PERMISSION_CATALOG.map((p) => p.key as string);
    await tx.rolePermission.deleteMany({ where: { permissionKey: { notIn: keys } } });
    await tx.permission.deleteMany({ where: { key: { notIn: keys } } });
  }, SYNC_TRANSACTION);
}
