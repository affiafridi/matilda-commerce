import { Injectable } from '@nestjs/common';
import {
  type BLOG_CATEGORY_ACTIONS,
  type BlogCategoryCreate,
  type BlogCategoryUpdate,
  type ContentStatus,
  contentMachine,
} from '@matilda/validation';
import { uuidv7 } from '../../common/ids/uuid7';
import type { Prisma } from '../../generated/prisma/client';
import { type AdminActor, isUniqueViolation, notFound } from '../admin/admin-common';
import type { Tx } from '../admin/brand-access';
import { ContentAccess, contentConflict } from './content-common';

export type BlogCategoryAction = (typeof BLOG_CATEGORY_ACTIONS)[number];

const TARGET: Record<BlogCategoryAction, ContentStatus> = {
  publish: 'PUBLISHED',
  unpublish: 'DRAFT',
  archive: 'ARCHIVED',
  reopen: 'DRAFT',
};

const INCLUDE = {
  translations: { orderBy: { language: 'asc' } },
  _count: { select: { posts: true } },
} satisfies Prisma.BlogCategoryInclude;
type Row = Prisma.BlogCategoryGetPayload<{ include: typeof INCLUDE }>;

const view = (c: Row) => ({
  id: c.id,
  status: c.status,
  sortOrder: c.sortOrder,
  postCount: c._count.posts,
  translations: c.translations.map((t) => ({ language: t.language, name: t.name, slug: t.slug })),
});

const slugTaken = () =>
  contentConflict('ADDRESS_TAKEN', 'Another blog category already uses one of these addresses.');

/** Blog categories belong to the whole brand: one level, no tags (schema draft, question 4). */
@Injectable()
export class BlogCategoriesService {
  constructor(private readonly access: ContentAccess) {}

  list(actor: AdminActor, brandId: string) {
    return this.access.runReaching(actor, brandId, ['cms.view'], async (tx) => ({
      items: (
        await tx.blogCategory.findMany({
          where: { brandId },
          include: INCLUDE,
          orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
          take: 500,
        })
      ).map(view),
    }));
  }

  async create(actor: AdminActor, brandId: string, input: BlogCategoryCreate) {
    try {
      return await this.access.run(actor, brandId, 'cms.edit', async (tx) => {
        const id = uuidv7();
        await tx.blogCategory.create({ data: { id, brandId, sortOrder: input.sortOrder } });
        await this.writeTranslations(tx, brandId, id, input.translations);
        const row = await this.load(tx, brandId, id);
        await this.access.record(
          tx,
          actor,
          brandId,
          'content.blog_category.create',
          'blog_category',
          id,
          undefined,
          view(row),
        );
        return view(row);
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw slugTaken();
      throw err;
    }
  }

  async update(actor: AdminActor, brandId: string, id: string, input: BlogCategoryUpdate) {
    try {
      return await this.access.run(actor, brandId, 'cms.edit', async (tx) => {
        const before = await this.load(tx, brandId, id);
        // What visitors already see changes only with publishing rights.
        if (before.status === 'PUBLISHED') this.access.require(actor, brandId, 'cms.publish');
        if (input.sortOrder !== undefined) {
          await tx.blogCategory.update({ where: { id }, data: { sortOrder: input.sortOrder } });
        }
        if (input.translations) await this.writeTranslations(tx, brandId, id, input.translations);
        const row = await this.load(tx, brandId, id);
        await this.access.record(
          tx,
          actor,
          brandId,
          'content.blog_category.update',
          'blog_category',
          id,
          view(before),
          view(row),
        );
        return view(row);
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw slugTaken();
      throw err;
    }
  }

  act(actor: AdminActor, brandId: string, id: string, action: BlogCategoryAction) {
    return this.access.run(actor, brandId, 'cms.publish', async (tx) => {
      await tx.$queryRaw`SELECT id FROM blog_category WHERE id = ${id}::uuid FOR UPDATE`;
      const before = await this.load(tx, brandId, id);
      const to = TARGET[action];
      const fits =
        contentMachine.can(before.status, to) &&
        (action !== 'reopen' || before.status === 'ARCHIVED') &&
        (action !== 'unpublish' || before.status === 'PUBLISHED');
      if (!fits) {
        throw contentConflict('INVALID_STATUS', 'This action does not fit the category status.');
      }
      await tx.blogCategory.update({ where: { id }, data: { status: to } });
      const row = await this.load(tx, brandId, id);
      await this.access.record(
        tx,
        actor,
        brandId,
        `content.blog_category.${action}`,
        'blog_category',
        id,
        { status: before.status },
        { status: to },
      );
      return view(row);
    });
  }

  private async load(tx: Tx, brandId: string, id: string): Promise<Row> {
    const row = await tx.blogCategory.findFirst({ where: { id, brandId }, include: INCLUDE });
    if (!row) throw notFound('Blog category');
    return row;
  }

  private async writeTranslations(
    tx: Tx,
    brandId: string,
    blogCategoryId: string,
    translations: BlogCategoryCreate['translations'],
  ): Promise<void> {
    await tx.blogCategoryTranslation.deleteMany({ where: { blogCategoryId } });
    await tx.blogCategoryTranslation.createMany({
      data: translations.map((t) => ({ brandId, blogCategoryId, ...t })),
    });
  }
}
