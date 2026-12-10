import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { Actor, type AdminActor, uuidPipe } from '../admin/admin-common';
import { type RequestWithTenant, requireTenant } from '../customer-auth/customer-request-security';
import { CustomerSessionGuard } from '../customer-auth/customer-session.guard';
import { PublicRoute, RequirePermission } from '../iam/authorization/decorators';
import { TenantGuard } from '../tenancy/tenant.guard';
import {
  type ModerateBody,
  type ReviewBody,
  ReviewsService,
  adminReviewQuery,
  moderateBody,
  publicReviewQuery,
  reviewBody,
} from './reviews.service';
import type { z } from '@matilda/validation';

/** What shoppers read: approved reviews of one product, brand from the host. */
@PublicRoute()
@ApiTags('reviews')
@UseGuards(TenantGuard)
@Controller({ path: 'catalog/products/:productId/reviews', version: '1' })
export class PublicReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get()
  @ApiOperation({ summary: 'Approved reviews and the rating summary of a product' })
  list(
    @Req() req: RequestWithTenant,
    @Res({ passthrough: true }) res: Response,
    @Param('productId', uuidPipe) productId: string,
    @Query(new ZodValidationPipe(publicReviewQuery)) query: z.infer<typeof publicReviewQuery>,
  ) {
    res.set({
      'Cache-Control': 'public, max-age=60, stale-while-revalidate=120',
      Vary: 'Host, X-Forwarded-Host',
    });
    return this.reviews.publicList(requireTenant(req).brand.id, productId, query.page);
  }
}

const privateHeaders = (res: Response): void => {
  res.set({ 'Cache-Control': 'no-store', Vary: 'Cookie, Host, X-Forwarded-Host' });
};

/** A signed-in customer's own reviews: session cookie, CSRF on writes. */
@PublicRoute() // Not a staff route; CustomerSessionGuard authenticates and fails closed with 401.
@ApiTags('reviews')
@UseGuards(TenantGuard, CustomerSessionGuard)
@Controller({ path: 'customer/reviews', version: '1' })
export class CustomerReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get('product/:productId')
  @ApiOperation({ summary: 'May I review this product, and what did I write?' })
  mine(
    @Req() req: RequestWithTenant,
    @Res({ passthrough: true }) res: Response,
    @Param('productId', uuidPipe) productId: string,
  ) {
    privateHeaders(res);
    return this.reviews.mine(
      requireTenant(req).brand.id,
      req.customerSession?.customerId ?? '',
      productId,
    );
  }

  @Post()
  @ApiOperation({ summary: 'Write a review (waits for approval before it shows)' })
  create(@Req() req: RequestWithTenant, @Body(new ZodValidationPipe(reviewBody)) body: ReviewBody) {
    return this.reviews.create(
      requireTenant(req).brand.id,
      req.customerSession?.customerId ?? '',
      body,
    );
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Req() req: RequestWithTenant, @Param('id', uuidPipe) id: string): Promise<void> {
    await this.reviews.removeMine(
      requireTenant(req).brand.id,
      req.customerSession?.customerId ?? '',
      id,
    );
  }
}

/** Staff moderation. */
@ApiTags('admin-reviews')
@Controller({ path: 'admin/brands/:brandId/reviews', version: '1' })
export class AdminReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get()
  @RequirePermission('reviews.view')
  list(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(new ZodValidationPipe(adminReviewQuery)) query: z.infer<typeof adminReviewQuery>,
  ) {
    return this.reviews.list(actor, brandId, query);
  }

  @Post(':id/moderate')
  @HttpCode(200)
  @RequirePermission('reviews.moderate')
  moderate(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
    @Body(new ZodValidationPipe(moderateBody)) body: ModerateBody,
  ) {
    return this.reviews.moderate(actor, brandId, id, body);
  }
}
