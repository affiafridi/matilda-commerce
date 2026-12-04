import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { withScope } from '../../database/scope';
import { AuditService } from '../audit/audit.service';

const platform = { brandIds: [], platform: true } as const;
const BATCH = 200;

interface Due {
  id: string;
}

/**
 * Carries out publication schedules (D7-03): scheduled pages go live at their time and pages with
 * an end are taken down. Rows are claimed with `SKIP LOCKED`, so several API instances may run it.
 */
@Injectable()
export class ContentScheduleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async runDue(now = new Date()): Promise<{ published: number; unpublished: number }> {
    return withScope(this.prisma.client, platform, async (tx) => {
      const starting = await tx.$queryRaw<Due[]>`
        SELECT id FROM content_page WHERE status = 'SCHEDULED' AND publish_at <= ${now}
        ORDER BY publish_at LIMIT ${BATCH} FOR UPDATE SKIP LOCKED`;
      for (const { id } of starting) {
        const page = await tx.contentPage.update({ where: { id }, data: { status: 'PUBLISHED' } });
        await this.audit.record(tx, {
          action: 'content.page.publish_due',
          targetType: 'content_page',
          targetId: id,
          actor: { type: 'SYSTEM' },
          brandId: page.brandId,
          marketId: page.marketId,
          after: { status: 'PUBLISHED', publishedRevision: page.publishedRevision },
        });
      }
      const ending = await tx.$queryRaw<Due[]>`
        SELECT id FROM content_page WHERE status = 'PUBLISHED' AND unpublish_at <= ${now}
        ORDER BY unpublish_at LIMIT ${BATCH} FOR UPDATE SKIP LOCKED`;
      for (const { id } of ending) {
        await tx.contentRoute.deleteMany({ where: { pageId: id } });
        const page = await tx.contentPage.update({
          where: { id },
          data: { status: 'DRAFT', publishAt: null, unpublishAt: null },
        });
        await this.audit.record(tx, {
          action: 'content.page.unpublish_due',
          targetType: 'content_page',
          targetId: id,
          actor: { type: 'SYSTEM' },
          brandId: page.brandId,
          marketId: page.marketId,
          after: { status: 'DRAFT' },
        });
      }
      return { published: starting.length, unpublished: ending.length };
    });
  }
}
