import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import {
  type NotificationPreferenceInput,
  type NotificationPreviewInput,
  type NotificationTemplateInput,
  notificationChannelSchema,
  notificationEventSchema,
  notificationJobStatusSchema,
  notificationPreferenceSchema,
  notificationPreviewSchema,
  notificationTemplateSchema,
  z,
} from '@matilda/validation';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { Actor, type AdminActor, uuidPipe } from '../admin/admin-common';
import { type RequestWithTenant, requireTenant } from '../customer-auth/customer-request-security';
import { CustomerSessionGuard } from '../customer-auth/customer-session.guard';
import { PublicRoute, RequirePermission } from '../iam/authorization/decorators';
import { TenantGuard } from '../tenancy/tenant.guard';
import { NotificationsService } from './notifications.service';

const logQuery = z.object({
  orderId: z.uuid().optional(),
  event: notificationEventSchema.optional(),
  status: notificationJobStatusSchema.optional(),
  channel: notificationChannelSchema.optional(),
});
type LogQuery = z.infer<typeof logQuery>;
const templateQuery = z.object({ event: notificationEventSchema.optional() });
type TemplateQuery = z.infer<typeof templateQuery>;

/** Notification log and templates for staff (Phase 6 step 6.10). */
@ApiTags('admin-notifications')
@Controller({ path: 'admin/brands/:brandId/notifications', version: '1' })
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get('log')
  @RequirePermission('notifications.view')
  @ApiOperation({ summary: 'What was sent, to whom (masked), and why anything failed' })
  log(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(new ZodValidationPipe(logQuery)) query: LogQuery,
  ) {
    return this.notifications.log(actor, brandId, query);
  }

  @Get('templates')
  @RequirePermission('notifications.view')
  @ApiOperation({ summary: 'All template versions, and the built-in wording used without one' })
  templates(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(new ZodValidationPipe(templateQuery)) query: TemplateQuery,
  ) {
    return this.notifications.listTemplates(actor, brandId, query.event);
  }

  @Post('templates')
  @HttpCode(201)
  @RequirePermission('notifications.manage')
  @ApiOperation({ summary: 'Save a new version of a template; it replaces the live one' })
  createTemplate(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Body(new ZodValidationPipe(notificationTemplateSchema)) body: NotificationTemplateInput,
  ) {
    return this.notifications.createTemplate(actor, brandId, body);
  }

  @Post('templates/preview')
  @HttpCode(200)
  @RequirePermission('notifications.manage')
  @ApiOperation({ summary: 'Show a template with sample values; nothing is saved or sent' })
  preview(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Body(new ZodValidationPipe(notificationPreviewSchema)) body: NotificationPreviewInput,
  ) {
    return this.notifications.preview(actor, brandId, body);
  }
}

const inboxQuery = z.object({ limit: z.coerce.number().int().min(1).max(100).default(30) });
type InboxQuery = z.infer<typeof inboxQuery>;

/** The signed-in customer's own messages and channel switches (Phase 6 step 6.11). */
@PublicRoute() // Not a staff route; CustomerSessionGuard authenticates and fails closed with 401.
@ApiTags('customer-notifications')
@UseGuards(TenantGuard, CustomerSessionGuard)
@Controller({ path: 'customer', version: '1' })
export class CustomerNotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get('notifications')
  @ApiOperation({ summary: 'In-app messages, newest first' })
  inbox(
    @Req() req: RequestWithTenant,
    @Res({ passthrough: true }) res: Response,
    @Query(new ZodValidationPipe(inboxQuery)) query: InboxQuery,
  ) {
    res.set({ 'Cache-Control': 'no-store', Vary: 'Cookie, Host, X-Forwarded-Host' });
    return this.notifications.inbox(
      requireTenant(req).brand.id,
      req.customerSession?.customerId ?? '',
      query.limit,
    );
  }

  @Post('notifications/:messageId/read')
  @HttpCode(204)
  @ApiOperation({ summary: 'Mark a message as read' })
  async read(
    @Req() req: RequestWithTenant,
    @Param('messageId', uuidPipe) messageId: string,
  ): Promise<void> {
    await this.notifications.markRead(
      requireTenant(req).brand.id,
      req.customerSession?.customerId ?? '',
      messageId,
    );
  }

  @Get('notification-preferences')
  @ApiOperation({ summary: 'Which channels the customer receives order messages on' })
  preferences(@Req() req: RequestWithTenant, @Res({ passthrough: true }) res: Response) {
    res.set({ 'Cache-Control': 'no-store', Vary: 'Cookie, Host, X-Forwarded-Host' });
    return this.notifications.preferences(
      requireTenant(req).brand.id,
      req.customerSession?.customerId ?? '',
    );
  }

  @Put('notification-preferences')
  @HttpCode(200)
  @ApiOperation({ summary: 'Switch one channel on or off' })
  setPreference(
    @Req() req: RequestWithTenant,
    @Body(new ZodValidationPipe(notificationPreferenceSchema)) body: NotificationPreferenceInput,
  ) {
    return this.notifications.setPreference(
      requireTenant(req).brand.id,
      req.customerSession?.customerId ?? '',
      body.channel,
      body.enabled,
    );
  }
}
