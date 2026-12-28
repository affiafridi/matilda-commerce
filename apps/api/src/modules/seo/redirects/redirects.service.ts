import { Injectable } from '@nestjs/common';
import {
  type RedirectInput,
  type RedirectUpdate,
  REDIRECT_SOURCES,
  normalizeSitePath,
  paginationQuerySchema,
  z,
} from '@matilda/validation';
import { ApiException } from '../../../common/errors/api-exception';
import { uuidv7 } from '../../../common/ids/uuid7';
import type { Prisma, Redirect } from '../../../generated/prisma/client';
import { type AdminActor, isUniqueViolation, notFound } from '../../admin/admin-common';
import { SeoAccess, seoInvalid } from '../seo-common';

const flag = z.enum(['true', 'false']).transform((v) => v === 'true');

export const redirectListQuery = paginationQuerySchema.extend({
  q: z.string().trim().min(1).max(500).optional(),
  source: z.enum(REDIRECT_SOURCES).optional(),
  active: flag.optional(),
});
export const notFoundListQuery = paginationQuerySchema.extend({ resolved: flag.optional() });

const view = (r: Redirect) => ({
  id: r.id,
  fromPath: r.fromPath,
  to: r.toTarget,
  status: r.status,
  source: r.source,
  active: r.active,
  hits: r.hits,
  lastHitAt: r.lastHitAt?.toISOString() ?? null,
  updatedAt: r.updatedAt.toISOString(),
});

/** A target on the site is spelled like every other address; its query and anchor are kept. */
export function normalizeTarget(to: string): string {
  if (!to.startsWith('/')) return to;
  const at = to.search(/[?#]/);
  return at < 0 ? normalizeSitePath(to) : `${normalizeSitePath(to)}${to.slice(at)}`;
}

/** The database refuses loops and long chains; say which. */
function explain(err: unknown): unknown {
  if (isUniqueViolation(err)) {
    return new ApiException(409, 'REDIRECT_EXISTS', 'This address already has a redirect.');
  }
  const text = err instanceof Error ? `${err.message} ${JSON.stringify(err)}` : '';
  if (/make a loop|redirect_not_itself/.test(text)) {
    return new ApiException(422, 'REDIRECT_LOOP', 'This redirect would lead back to itself.');
  }
  if (/chain longer/.test(text)) {
    return new ApiException(
      422,
      'REDIRECT_CHAIN',
      'Visitors would pass through too many redirects. Point this one at the final address.',
    );
  }
  return err;
}

/**
 * The redirect manager and the log of missing addresses (Phase 7 step 7.7). Redirects belong to the
 * whole brand. They are never deleted, only switched off.
 */
@Injectable()
export class RedirectsService {
  constructor(private readonly access: SeoAccess) {}

  list(actor: AdminActor, brandId: string, query: z.infer<typeof redirectListQuery>) {
    return this.access.runReaching(actor, brandId, ['seo.view'], async (tx) => {
      const where: Prisma.RedirectWhereInput = {
        brandId,
        ...(query.source && { source: query.source }),
        ...(query.active !== undefined && { active: query.active }),
        ...(query.q && {
          OR: [{ fromPath: { contains: query.q } }, { toTarget: { contains: query.q } }],
        }),
      };
      const total = await tx.redirect.count({ where });
      const rows = await tx.redirect.findMany({
        where,
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      });
      return { items: rows.map(view), total, page: query.page, pageSize: query.pageSize };
    });
  }

  async create(actor: AdminActor, brandId: string, input: RedirectInput) {
    const fromPath = normalizeSitePath(input.fromPath);
    const toTarget = normalizeTarget(input.to);
    if (fromPath === '/') {
      throw seoInvalid([{ path: 'fromPath', message: 'The home page cannot be redirected.' }]);
    }
    try {
      return await this.access.run(actor, brandId, 'seo.edit', async (tx) => {
        const key = { brandId_fromPath: { brandId, fromPath } };
        const before = await tx.redirect.findUnique({ where: key });
        if (before?.active) {
          throw new ApiException(409, 'REDIRECT_EXISTS', 'This address already has a redirect.');
        }
        const data = {
          toTarget,
          status: input.status,
          source: 'MANUAL' as const,
          active: true,
        };
        const row = before
          ? await tx.redirect.update({ where: { id: before.id }, data })
          : await tx.redirect.create({
              data: { id: uuidv7(), brandId, fromPath, createdByStaffId: actor.staffId, ...data },
            });
        await tx.notFoundHit.updateMany({
          where: { brandId, path: fromPath },
          data: { resolvedRedirectId: row.id },
        });
        await this.access.record(
          tx,
          actor,
          brandId,
          'seo.redirect.create',
          'redirect',
          row.id,
          before ? view(before) : undefined,
          view(row),
        );
        return view(row);
      });
    } catch (err) {
      throw explain(err);
    }
  }

  async update(actor: AdminActor, brandId: string, id: string, input: RedirectUpdate) {
    try {
      return await this.access.run(actor, brandId, 'seo.edit', async (tx) => {
        const before = await tx.redirect.findFirst({ where: { id, brandId } });
        if (!before) throw notFound('Redirect');
        const row = await tx.redirect.update({
          where: { id },
          data: {
            ...(input.to !== undefined && { toTarget: normalizeTarget(input.to) }),
            ...(input.status !== undefined && { status: input.status }),
            ...(input.active !== undefined && { active: input.active }),
          },
        });
        await this.access.record(
          tx,
          actor,
          brandId,
          'seo.redirect.update',
          'redirect',
          id,
          view(before),
          view(row),
        );
        return view(row);
      });
    } catch (err) {
      throw explain(err);
    }
  }

  /** Missing addresses, most requested first. */
  missing(actor: AdminActor, brandId: string, query: z.infer<typeof notFoundListQuery>) {
    return this.access.runReaching(actor, brandId, ['seo.view'], async (tx) => {
      const where: Prisma.NotFoundHitWhereInput = {
        brandId,
        ...(query.resolved !== undefined && {
          resolvedRedirectId: query.resolved ? { not: null } : null,
        }),
      };
      const total = await tx.notFoundHit.count({ where });
      const rows = await tx.notFoundHit.findMany({
        where,
        orderBy: [{ hits: 'desc' }, { lastSeenAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      });
      return {
        items: rows.map((r) => ({
          id: r.id,
          path: r.path,
          referrerHost: r.referrerHost,
          hits: r.hits,
          firstSeenAt: r.firstSeenAt.toISOString(),
          lastSeenAt: r.lastSeenAt.toISOString(),
          resolvedRedirectId: r.resolvedRedirectId,
        })),
        total,
        page: query.page,
        pageSize: query.pageSize,
      };
    });
  }
}
