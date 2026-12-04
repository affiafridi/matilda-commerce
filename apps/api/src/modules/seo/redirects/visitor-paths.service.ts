import { Injectable } from '@nestjs/common';
import {
  type NotFoundReport,
  MAX_NOT_FOUND_PATHS,
  MAX_REDIRECT_CHAIN,
  NOT_FOUND_RARE_BELOW,
  NOT_FOUND_RETENTION_DAYS,
  normalizeSitePath,
} from '@matilda/validation';
import { uuidv7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../database/prisma.service';
import { withScope } from '../../../database/scope';
import { SeoAccess } from '../seo-common';

const MAX_PATH = 500;

/**
 * Whether an address may carry something personal: an email address, or a long unbroken run of
 * letters and digits as sign-in and reset links have. Such addresses are not written down.
 */
export function looksPrivate(path: string): boolean {
  return path.split('/').some((segment) => {
    let plain = segment;
    try {
      plain = decodeURIComponent(segment);
    } catch {
      // Keep the segment as sent.
    }
    return plain.includes('@') || /[A-Za-z0-9_]{32,}/.test(plain);
  });
}

/** Only the host a visitor came from is kept, never the full address. */
export function referrerHost(referrer: string | null | undefined): string | null {
  if (!referrer || !URL.canParse(referrer)) return null;
  const host = new URL(referrer).hostname;
  return /^[A-Za-z0-9.-]{1,253}$/.test(host) ? host : null;
}

/** What visitors' addresses do (step 7.7): find a redirect, or note that nothing was there. */
@Injectable()
export class VisitorPathsService {
  constructor(
    private readonly access: SeoAccess,
    private readonly prisma: PrismaService,
  ) {}

  /** Where an address now leads, following redirects of redirects to the end. */
  redirect(brandId: string, requested: string) {
    const fromPath = normalizeSitePath(requested);
    return this.access.runPublic(brandId, async (tx) => {
      const first = await tx.redirect.findFirst({ where: { brandId, fromPath, active: true } });
      if (!first) return { redirect: null };
      let to = first.toTarget;
      let permanent = first.status === 301;
      for (let step = 1; step < MAX_REDIRECT_CHAIN && to.startsWith('/'); step += 1) {
        const next = await tx.redirect.findFirst({
          where: { brandId, fromPath: to, active: true },
        });
        if (!next) break;
        to = next.toTarget;
        permanent &&= next.status === 301;
      }
      // Counted without touching `updated_at`, which says when staff last changed the redirect.
      await tx.$executeRaw`
        UPDATE redirect SET hits = hits + 1, last_hit_at = now() WHERE id = ${first.id}::uuid`;
      return { redirect: { to, status: permanent ? 301 : 302 } };
    });
  }

  async reportMissing(brandId: string, report: NotFoundReport): Promise<void> {
    const path = normalizeSitePath(report.path);
    if (path === '/' || path.length > MAX_PATH || looksPrivate(path)) return;
    const host = referrerHost(report.referrer);
    await this.access.runPublic(brandId, async (tx) => {
      if (await tx.redirect.findFirst({ where: { brandId, fromPath: path, active: true } })) return;
      const known = await tx.notFoundHit.findUnique({
        where: { brandId_path: { brandId, path } },
        select: { id: true },
      });
      if (!known && (await tx.notFoundHit.count({ where: { brandId } })) >= MAX_NOT_FOUND_PATHS) {
        // Full: the least requested, longest unseen address makes room.
        const spare = await tx.notFoundHit.findFirst({
          where: { brandId },
          orderBy: [{ hits: 'asc' }, { lastSeenAt: 'asc' }],
          select: { id: true },
        });
        if (spare) await tx.notFoundHit.deleteMany({ where: { id: spare.id } });
      }
      await tx.$executeRaw`
        INSERT INTO not_found_hit (id, brand_id, path, referrer_host)
        VALUES (${uuidv7()}::uuid, ${brandId}::uuid, ${path}, ${host})
        ON CONFLICT (brand_id, path) DO UPDATE SET
          hits = not_found_hit.hits + 1,
          last_seen_at = now(),
          referrer_host = COALESCE(EXCLUDED.referrer_host, not_found_hit.referrer_host)`;
    });
  }

  /** Forgets rarely requested addresses nobody has asked for lately. */
  async forgetOld(now = new Date()): Promise<number> {
    const before = new Date(now.getTime() - NOT_FOUND_RETENTION_DAYS * 86_400_000);
    return withScope(this.prisma.client, { brandIds: [], platform: true }, async (tx) => {
      const gone = await tx.notFoundHit.deleteMany({
        where: { lastSeenAt: { lt: before }, hits: { lt: NOT_FOUND_RARE_BELOW } },
      });
      return gone.count;
    });
  }
}
