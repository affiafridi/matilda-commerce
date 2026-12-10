import { Injectable } from '@nestjs/common';
import {
  type ContentKind,
  type ContentPageCreate,
  type ContentPageUpdate,
  type ContentPublish,
  type ContentSchedule,
  type ContentStatus,
  type PageSection,
  type PageTranslationInput,
  RESERVED_CATEGORY_SLUGS,
  contentMachine,
  pageSectionsSchema,
} from '@matilda/validation';
import type { ApiFieldError } from '@matilda/types';
import { ApiException } from '../../common/errors/api-exception';
import { uuidv7 } from '../../common/ids/uuid7';
import { Prisma } from '../../generated/prisma/client';
import { type AdminActor, isUniqueViolation, notFound } from '../admin/admin-common';
import type { Tx } from '../admin/brand-access';
import { can } from '../iam/authorization/scope';
import { ContentAccess, contentConflict, contentInvalid } from './content-common';
import { sectionErrors } from './content-references';
import { renderRichText } from './rich-text';
import { redirectMovedAddresses } from '../seo/redirects/redirect-writer';

const INCLUDE = {
  translations: { orderBy: { language: 'asc' } },
} satisfies Prisma.ContentPageInclude;
type PageRow = Prisma.ContentPageGetPayload<{ include: typeof INCLUDE }>;

export interface PageListQuery {
  kind?: ContentKind;
  status?: ContentStatus;
  marketId?: string;
  q?: string;
  page: number;
  pageSize: number;
}

/** What a publication keeps: everything the public needs, exactly as it was approved. */
export interface PageSnapshot {
  kind: PageRow['kind'];
  marketId: string | null;
  sections: PageSection[];
  translations: PageTranslationInput[];
  blogCategoryId: string | null;
  authorName: string | null;
  coverMediaId: string | null;
}

const translationView = (t: PageRow['translations'][number]) => ({
  language: t.language,
  title: t.title,
  slug: t.slug,
  excerpt: t.excerpt,
  seoTitle: t.seoTitle,
  seoDescription: t.seoDescription,
});

const summaryView = (p: PageRow) => ({
  id: p.id,
  kind: p.kind,
  status: p.status,
  marketId: p.marketId,
  blogCategoryId: p.blogCategoryId,
  publishAt: p.publishAt?.toISOString() ?? null,
  unpublishAt: p.unpublishAt?.toISOString() ?? null,
  publishedRevision: p.publishedRevision,
  draftVersion: p.draftVersion,
  updatedAt: p.updatedAt.toISOString(),
  translations: p.translations.map(translationView),
});

const sectionsOf = (value: Prisma.JsonValue): PageSection[] => pageSectionsSchema.parse(value);

const pageView = (p: PageRow) => ({
  ...summaryView(p),
  sections: sectionsOf(p.sections),
  authorName: p.authorName,
  coverMediaId: p.coverMediaId,
});

const snapshotOf = (p: PageRow): PageSnapshot => ({
  kind: p.kind,
  marketId: p.marketId,
  sections: sectionsOf(p.sections),
  translations: p.translations.map(translationView),
  blogCategoryId: p.blogCategoryId,
  authorName: p.authorName,
  coverMediaId: p.coverMediaId,
});

/** The short form kept in the audit log; page bodies live in revisions, not in audit rows. */
const auditView = (p: PageRow) => ({
  status: p.status,
  marketId: p.marketId,
  draftVersion: p.draftVersion,
  publishedRevision: p.publishedRevision,
  titles: Object.fromEntries(p.translations.map((t) => [t.language, t.title])),
});

/** What a draft may still lack but a publication may not. */
function publishErrors(page: PageRow): ApiFieldError[] {
  const errors: ApiFieldError[] = [];
  if (page.kind !== 'HOMEPAGE') {
    page.translations.forEach((t, i) => {
      if (!t.slug) {
        errors.push({
          path: `translations.${i}.slug`,
          message: 'Add an address before publishing.',
        });
      }
    });
  }
  if (!sectionsOf(page.sections).some((s) => s.visible)) {
    errors.push({ path: 'sections', message: 'Add at least one visible section.' });
  }
  return errors;
}

/** A page sits directly under the language, so a category or a shop page may already hold its address. */
async function assertRootFree(
  tx: Tx,
  brandId: string,
  translations: readonly { language: string; slug: string | null }[],
): Promise<void> {
  for (const t of translations) {
    if (!t.slug) continue;
    const used =
      RESERVED_CATEGORY_SLUGS.includes(t.slug) ||
      (await tx.categoryTranslation.findFirst({
        where: { brandId, language: t.language, slug: t.slug },
        select: { slug: true },
      }));
    if (used) {
      throw contentConflict(
        'ADDRESS_TAKEN',
        `The address "${t.slug}" is used by a category or a shop page; choose another.`,
      );
    }
  }
}

const addressTaken = () =>
  contentConflict('ADDRESS_TAKEN', 'Another published page already uses one of these addresses.');

/** Outside publishing, the only thing that can clash is the one homepage per brand and market. */
async function oneHomepage<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw contentConflict('HOMEPAGE_EXISTS', 'There is already a homepage for this market.');
    }
    throw err;
  }
}

/**
 * Pages and blog posts (Phase 7 step 7.3, D7-02, D7-03). Staff edit a working copy; publishing or
 * scheduling copies it into an unchangeable revision and claims its addresses. The public reads
 * revisions only, so a half-finished edit is never visible.
 */
@Injectable()
export class ContentPagesService {
  constructor(private readonly access: ContentAccess) {}

  // ------------------------------------------------------------------ reading

  list(actor: AdminActor, brandId: string, query: PageListQuery) {
    return this.access.runReaching(actor, brandId, ['cms.view'], async (tx) => {
      const markets = await tx.market.findMany({ where: { brandId }, select: { id: true } });
      const visible = markets
        .map((m) => m.id)
        .filter((marketId) => can(actor.grants, 'cms.view', { brandId, marketId }));
      const where: Prisma.ContentPageWhereInput = {
        brandId,
        ...(query.kind && { kind: query.kind }),
        ...(query.status && { status: query.status }),
        // Content for every market is part of each market, so anyone who reaches the brand sees it.
        AND: [
          { OR: [{ marketId: null }, { marketId: { in: visible } }] },
          ...(query.marketId ? [{ marketId: query.marketId }] : []),
        ],
        ...(query.q && {
          translations: { some: { title: { contains: query.q, mode: 'insensitive' as const } } },
        }),
      };
      const [total, rows] = await Promise.all([
        tx.contentPage.count({ where }),
        tx.contentPage.findMany({
          where,
          include: INCLUDE,
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ]);
      return { items: rows.map(summaryView), total, page: query.page, pageSize: query.pageSize };
    });
  }

  get(actor: AdminActor, brandId: string, id: string) {
    return this.access.runReaching(actor, brandId, ['cms.view'], async (tx) => {
      return pageView(await this.loadVisible(tx, actor, brandId, id));
    });
  }

  /** The working copy as it would be rendered, for the editor's preview. */
  preview(actor: AdminActor, brandId: string, id: string, language: string) {
    return this.access.runReaching(actor, brandId, ['cms.view'], async (tx) => {
      const page = await this.loadVisible(tx, actor, brandId, id);
      const translation =
        page.translations.find((t) => t.language === language) ??
        page.translations.find((t) => t.language === 'en')!;
      const pick = <T>(text: { en: T; ar?: T }): T =>
        translation.language === 'ar' ? (text.ar ?? text.en) : text.en;
      return {
        language: translation.language,
        title: translation.title,
        excerpt: translation.excerpt,
        sections: sectionsOf(page.sections)
          .filter((s) => s.visible)
          .map((s) => {
            if (s.type === 'TEXT') return { type: s.type, html: renderRichText(pick(s.body)) };
            if (s.type === 'DELIVERY_AREAS') {
              return { type: s.type, heading: s.heading ? pick(s.heading) || s.heading.en : null };
            }
            if (s.type === 'FAQ') {
              const local = (t: { en: string; ar?: string }) => pick(t) || t.en;
              return {
                type: s.type,
                heading: s.heading ? local(s.heading) : null,
                items: s.items.map((i) => ({
                  question: local(i.question),
                  answer: local(i.answer),
                })),
              };
            }
            return s;
          }),
      };
    });
  }

  revisions(actor: AdminActor, brandId: string, id: string) {
    return this.access.runReaching(actor, brandId, ['cms.view'], async (tx) => {
      const page = await this.loadVisible(tx, actor, brandId, id);
      const rows = await tx.contentRevision.findMany({
        where: { pageId: id },
        orderBy: { revision: 'desc' },
        select: { revision: true, publishedByStaffId: true, createdAt: true },
        take: 100,
      });
      return {
        items: rows.map((r) => ({
          revision: r.revision,
          publishedByStaffId: r.publishedByStaffId,
          createdAt: r.createdAt.toISOString(),
          live: page.status !== 'DRAFT' && r.revision === page.publishedRevision,
        })),
      };
    });
  }

  revision(actor: AdminActor, brandId: string, id: string, revision: number) {
    return this.access.runReaching(actor, brandId, ['cms.view'], async (tx) => {
      await this.loadVisible(tx, actor, brandId, id);
      const row = await tx.contentRevision.findFirst({ where: { pageId: id, revision } });
      if (!row) throw notFound('Revision');
      return {
        revision: row.revision,
        createdAt: row.createdAt.toISOString(),
        snapshot: row.snapshot as unknown as PageSnapshot,
      };
    });
  }

  // ------------------------------------------------------------------ drafting

  create(actor: AdminActor, brandId: string, input: ContentPageCreate) {
    return oneHomepage(
      this.access.runReaching(actor, brandId, ['cms.edit'], async (tx) => {
        this.assertScope(actor, brandId, input.marketId, 'cms.edit');
        if (input.kind !== 'BLOG_POST') this.assertNoBlogFields(input);
        await this.assertReferences(tx, brandId, input);
        await this.assertSections(tx, brandId, input.sections, input.marketId);
        const id = uuidv7();
        await tx.contentPage.create({
          data: {
            id,
            brandId,
            marketId: input.marketId,
            kind: input.kind,
            sections: input.sections as Prisma.InputJsonValue,
            blogCategoryId: input.blogCategoryId,
            authorName: input.authorName,
            coverMediaId: input.coverMediaId,
            createdByStaffId: actor.staffId,
            updatedByStaffId: actor.staffId,
          },
        });
        await this.writeTranslations(tx, brandId, id, input.kind, input.translations);
        const page = await this.load(tx, brandId, id);
        await this.record(tx, actor, page, 'content.page.create');
        return pageView(page);
      }),
    );
  }

  update(actor: AdminActor, brandId: string, id: string, input: ContentPageUpdate) {
    return oneHomepage(
      this.access.runReaching(actor, brandId, ['cms.edit'], async (tx) => {
        const before = await this.lock(tx, actor, brandId, id, 'cms.edit');
        if (before.status === 'ARCHIVED') {
          throw contentConflict('PAGE_ARCHIVED', 'Reopen the page before editing it.');
        }
        if (before.draftVersion !== input.draftVersion) {
          throw contentConflict(
            'DRAFT_CHANGED',
            'Someone else saved this page. Load it again before saving your change.',
          );
        }
        if (input.marketId !== undefined) {
          this.assertScope(actor, brandId, input.marketId, 'cms.edit');
        }
        if (before.kind !== 'BLOG_POST') this.assertNoBlogFields(input);
        await this.assertReferences(tx, brandId, input);
        if (input.sections || input.marketId !== undefined) {
          await this.assertSections(
            tx,
            brandId,
            input.sections ?? sectionsOf(before.sections),
            input.marketId !== undefined ? input.marketId : before.marketId,
          );
        }
        await tx.contentPage.update({
          where: { id },
          data: {
            ...(input.marketId !== undefined && { marketId: input.marketId }),
            ...(input.sections && { sections: input.sections as Prisma.InputJsonValue }),
            ...(input.blogCategoryId !== undefined && { blogCategoryId: input.blogCategoryId }),
            ...(input.authorName !== undefined && { authorName: input.authorName }),
            ...(input.coverMediaId !== undefined && { coverMediaId: input.coverMediaId }),
            draftVersion: before.draftVersion + 1,
            updatedByStaffId: actor.staffId,
          },
        });
        if (input.translations) {
          await this.writeTranslations(tx, brandId, id, before.kind, input.translations);
        }
        const page = await this.load(tx, brandId, id);
        await this.record(tx, actor, page, 'content.page.update', before);
        return pageView(page);
      }),
    );
  }

  /** Copies an earlier publication back into the working copy. Nothing goes live until published. */
  restore(actor: AdminActor, brandId: string, id: string, revision: number) {
    return oneHomepage(
      this.access.runReaching(actor, brandId, ['cms.edit'], async (tx) => {
        const before = await this.lock(tx, actor, brandId, id, 'cms.edit');
        if (before.status === 'ARCHIVED') {
          throw contentConflict('PAGE_ARCHIVED', 'Reopen the page before editing it.');
        }
        const row = await tx.contentRevision.findFirst({ where: { pageId: id, revision } });
        if (!row) throw notFound('Revision');
        const snapshot = row.snapshot as unknown as PageSnapshot;
        this.assertScope(actor, brandId, snapshot.marketId, 'cms.edit');
        await this.assertReferences(tx, brandId, snapshot);
        await tx.contentPage.update({
          where: { id },
          data: {
            marketId: snapshot.marketId,
            sections: snapshot.sections as Prisma.InputJsonValue,
            blogCategoryId: snapshot.blogCategoryId,
            authorName: snapshot.authorName,
            coverMediaId: snapshot.coverMediaId,
            draftVersion: before.draftVersion + 1,
            updatedByStaffId: actor.staffId,
          },
        });
        await this.writeTranslations(tx, brandId, id, before.kind, snapshot.translations);
        const page = await this.load(tx, brandId, id);
        await this.record(tx, actor, page, 'content.page.restore', before, { revision });
        return pageView(page);
      }),
    );
  }

  // ------------------------------------------------------------------ publishing

  publish(actor: AdminActor, brandId: string, id: string, input: ContentPublish) {
    return this.goLive(actor, brandId, id, 'PUBLISHED', input);
  }

  schedule(actor: AdminActor, brandId: string, id: string, input: ContentSchedule) {
    return this.goLive(actor, brandId, id, 'SCHEDULED', input);
  }

  unpublish(actor: AdminActor, brandId: string, id: string) {
    return this.takeDown(actor, brandId, id, 'DRAFT', 'content.page.unpublish', [
      'PUBLISHED',
      'SCHEDULED',
    ]);
  }

  archive(actor: AdminActor, brandId: string, id: string) {
    return this.takeDown(actor, brandId, id, 'ARCHIVED', 'content.page.archive', [
      'DRAFT',
      'PUBLISHED',
      'SCHEDULED',
    ]);
  }

  reopen(actor: AdminActor, brandId: string, id: string) {
    return this.takeDown(actor, brandId, id, 'DRAFT', 'content.page.reopen', ['ARCHIVED']);
  }

  private async goLive(
    actor: AdminActor,
    brandId: string,
    id: string,
    to: 'PUBLISHED' | 'SCHEDULED',
    input: { publishAt?: string; unpublishAt?: string | null },
  ) {
    try {
      return await this.access.runReaching(actor, brandId, ['cms.publish'], async (tx) => {
        const before = await this.lock(tx, actor, brandId, id, 'cms.publish');
        // Publishing again replaces the live revision, and a schedule can be moved.
        if (before.status !== to && !contentMachine.can(before.status, to)) {
          throw contentConflict(
            'INVALID_STATUS',
            to === 'SCHEDULED'
              ? 'Only a draft can be scheduled. Unpublish the page first.'
              : 'This page cannot be published from its current status.',
          );
        }
        const missing = publishErrors(before);
        if (missing.length > 0) throw contentInvalid(missing);
        // Referenced items may have changed since the draft was saved.
        await this.assertSections(tx, brandId, sectionsOf(before.sections), before.marketId);
        const last = await tx.contentRevision.aggregate({
          where: { pageId: id },
          _max: { revision: true },
        });
        const revision = (last._max.revision ?? 0) + 1;
        await tx.contentRevision.create({
          data: {
            id: uuidv7(),
            brandId,
            pageId: id,
            revision,
            snapshot: snapshotOf(before) as unknown as Prisma.InputJsonValue,
            publishedByStaffId: actor.staffId,
          },
        });
        const publishAt = input.publishAt
          ? new Date(input.publishAt)
          : before.status === 'PUBLISHED' && before.publishAt
            ? before.publishAt
            : new Date();
        // Not naming an end keeps one that is still ahead; `null` removes it.
        const unpublishAt =
          input.unpublishAt !== undefined
            ? input.unpublishAt && new Date(input.unpublishAt)
            : before.unpublishAt &&
                before.unpublishAt > publishAt &&
                before.unpublishAt > new Date()
              ? before.unpublishAt
              : null;
        if (before.kind !== 'HOMEPAGE') await assertRootFree(tx, brandId, before.translations);
        await tx.contentRoute.deleteMany({ where: { pageId: id } });
        await tx.contentPage.update({
          where: { id },
          data: {
            status: to,
            publishedRevision: revision,
            publishAt,
            unpublishAt: unpublishAt || null,
            updatedByStaffId: actor.staffId,
          },
        });
        // The homepage lives at the root of the site and claims no address.
        await tx.contentRoute.createMany({
          data: (before.kind === 'HOMEPAGE' ? [] : before.translations).map((t) => ({
            id: uuidv7(),
            brandId,
            marketId: before.marketId,
            language: t.language,
            slug: t.slug!,
            kind: before.kind,
            pageId: id,
            revision,
          })),
        });
        await this.redirectMoved(tx, actor, before);
        const page = await this.load(tx, brandId, id);
        await this.record(
          tx,
          actor,
          page,
          to === 'PUBLISHED' ? 'content.page.publish' : 'content.page.schedule',
          before,
        );
        return pageView(page);
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw addressTaken();
      throw err;
    }
  }

  private takeDown(
    actor: AdminActor,
    brandId: string,
    id: string,
    to: 'DRAFT' | 'ARCHIVED',
    action: string,
    from: ContentStatus[],
  ) {
    return oneHomepage(
      this.access.runReaching(actor, brandId, ['cms.publish'], async (tx) => {
        const before = await this.lock(tx, actor, brandId, id, 'cms.publish');
        if (!from.includes(before.status)) {
          throw contentConflict('INVALID_STATUS', 'This action does not fit the page status.');
        }
        await tx.contentRoute.deleteMany({ where: { pageId: id } });
        await tx.contentPage.update({
          where: { id },
          data: { status: to, publishAt: null, unpublishAt: null, updatedByStaffId: actor.staffId },
        });
        const page = await this.load(tx, brandId, id);
        await this.record(tx, actor, page, action, before);
        return pageView(page);
      }),
    );
  }

  // ------------------------------------------------------------------ helpers

  /** Addresses that differ from the previous publication send their visitors to the new ones. */
  private async redirectMoved(tx: Tx, actor: AdminActor, page: PageRow): Promise<void> {
    if (page.kind === 'HOMEPAGE' || !page.publishedRevision) return;
    const row = await tx.contentRevision.findFirst({
      where: { pageId: page.id, revision: page.publishedRevision },
      select: { snapshot: true },
    });
    if (!row) return;
    const previous = row.snapshot as unknown as PageSnapshot;
    await redirectMovedAddresses(tx, {
      brandId: page.brandId,
      staffId: actor.staffId,
      type: page.kind === 'BLOG_POST' ? 'BLOG_POST' : 'PAGE',
      before: previous.translations,
      after: page.translations,
      beforeMarketId: previous.marketId,
      afterMarketId: page.marketId,
    });
  }

  private async load(tx: Tx, brandId: string, id: string): Promise<PageRow> {
    const page = await tx.contentPage.findFirst({
      where: { id, brandId },
      include: INCLUDE,
    });
    if (!page) throw notFound('Page');
    return page;
  }

  private async loadVisible(tx: Tx, actor: AdminActor, brandId: string, id: string) {
    const page = await this.load(tx, brandId, id);
    if (page.marketId && !can(actor.grants, 'cms.view', { brandId, marketId: page.marketId })) {
      throw notFound('Page');
    }
    return page;
  }

  /** Locks the page for this transaction and checks the permission over its own scope. */
  private async lock(
    tx: Tx,
    actor: AdminActor,
    brandId: string,
    id: string,
    permission: 'cms.edit' | 'cms.publish',
  ): Promise<PageRow> {
    await tx.$queryRaw`SELECT id FROM content_page WHERE id = ${id}::uuid FOR UPDATE`;
    const page = await this.load(tx, brandId, id);
    this.assertScope(actor, brandId, page.marketId, permission);
    if (permission === 'cms.publish') await this.assertLiveScope(tx, actor, page);
    return page;
  }

  /**
   * The working copy may already name another market than the version visitors see. Replacing or
   * taking down that version needs the permission over its market too.
   */
  private async assertLiveScope(tx: Tx, actor: AdminActor, page: PageRow): Promise<void> {
    if (page.status !== 'PUBLISHED' && page.status !== 'SCHEDULED') return;
    const live = await tx.contentRevision.findFirst({
      where: { pageId: page.id, revision: page.publishedRevision ?? 0 },
      select: { snapshot: true },
    });
    if (!live) return;
    const { marketId } = live.snapshot as unknown as PageSnapshot;
    this.assertScope(actor, page.brandId, marketId, 'cms.publish');
  }

  /** A page for every market needs the permission over the whole brand. */
  private assertScope(
    actor: AdminActor,
    brandId: string,
    marketId: string | null,
    permission: 'cms.edit' | 'cms.publish',
  ): void {
    if (!can(actor.grants, permission, marketId ? { brandId, marketId } : { brandId })) {
      throw new ApiException(403, 'FORBIDDEN', 'You do not have permission to perform this action');
    }
  }

  private async assertSections(
    tx: Tx,
    brandId: string,
    sections: readonly PageSection[],
    marketId: string | null,
  ): Promise<void> {
    const errors = await sectionErrors(tx, brandId, sections, marketId);
    if (errors.length > 0) throw contentInvalid(errors);
  }

  private assertNoBlogFields(input: {
    blogCategoryId?: string | null;
    authorName?: string | null;
    coverMediaId?: string | null;
  }): void {
    const errors = (['blogCategoryId', 'authorName', 'coverMediaId'] as const)
      .filter((key) => input[key])
      .map((key) => ({ path: key, message: 'Only a blog post has this.' }));
    if (errors.length > 0) throw contentInvalid(errors);
  }

  private async assertReferences(
    tx: Tx,
    brandId: string,
    input: {
      marketId?: string | null;
      blogCategoryId?: string | null;
      coverMediaId?: string | null;
    },
  ): Promise<void> {
    const errors: ApiFieldError[] = [];
    if (
      input.marketId &&
      !(await tx.market.findFirst({ where: { id: input.marketId, brandId } }))
    ) {
      errors.push({ path: 'marketId', message: 'This market is not part of the brand.' });
    }
    if (
      input.blogCategoryId &&
      !(await tx.blogCategory.findFirst({
        where: { id: input.blogCategoryId, brandId, status: { not: 'ARCHIVED' } },
      }))
    ) {
      errors.push({ path: 'blogCategoryId', message: 'Choose a category of this brand.' });
    }
    if (
      input.coverMediaId &&
      !(await tx.mediaAsset.findFirst({ where: { id: input.coverMediaId, brandId } }))
    ) {
      errors.push({ path: 'coverMediaId', message: 'Choose an image of this brand.' });
    }
    if (errors.length > 0) throw contentInvalid(errors);
  }

  private async writeTranslations(
    tx: Tx,
    brandId: string,
    pageId: string,
    kind: ContentKind,
    translations: readonly PageTranslationInput[],
  ): Promise<void> {
    await tx.contentPageTranslation.deleteMany({ where: { pageId } });
    await tx.contentPageTranslation.createMany({
      data: translations.map((t) => ({
        brandId,
        pageId,
        language: t.language,
        title: t.title,
        slug: kind === 'HOMEPAGE' ? null : t.slug || null,
        excerpt: t.excerpt || null,
        seoTitle: t.seoTitle || null,
        seoDescription: t.seoDescription || null,
      })),
    });
  }

  private record(
    tx: Tx,
    actor: AdminActor,
    page: PageRow,
    action: string,
    before?: PageRow,
    extra?: Record<string, unknown>,
  ): Promise<void> {
    return this.access.recordFor(tx, actor, {
      brandId: page.brandId,
      marketId: page.marketId,
      action,
      targetType: 'content_page',
      targetId: page.id,
      before: before && auditView(before),
      after: { ...auditView(page), ...extra },
    });
  }
}
