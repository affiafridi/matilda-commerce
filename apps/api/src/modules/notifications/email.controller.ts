import { Body, Controller, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from '@matilda/validation';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { Actor, type AdminActor, uuidPipe } from '../admin/admin-common';
import { RequirePermission } from '../iam/authorization/decorators';
import {
  type AlertsInput,
  type EmailSettingsInput,
  EmailSettingsService,
  alertsSchema,
  emailSettingsSchema,
} from './email-settings.service';

const testBody = z.object({ to: z.string().trim().toLowerCase().email().max(255) });
const previewBody = z.object({
  subject: z.string().trim().max(200),
  body: z.string().trim().min(1).max(5000),
  language: z.string().regex(/^[a-z]{2,3}$/),
});

/** Where a brand's email goes out from, who hears about orders, and how its emails look. */
@ApiTags('admin-email')
@Controller({ path: 'admin/brands/:brandId/email', version: '1' })
export class EmailController {
  constructor(private readonly email: EmailSettingsService) {}

  @Get('settings')
  @RequirePermission('email.view')
  @ApiOperation({ summary: 'The brand’s email settings (never the password)' })
  get(@Actor() actor: AdminActor, @Param('brandId', uuidPipe) brandId: string) {
    return this.email.get(actor, brandId);
  }

  @Put('settings')
  @RequirePermission('email.manage')
  save(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Body(new ZodValidationPipe(emailSettingsSchema)) body: EmailSettingsInput,
  ) {
    return this.email.save(actor, brandId, body);
  }

  @Post('settings/test')
  @HttpCode(200)
  @RequirePermission('email.manage')
  @ApiOperation({ summary: 'Send a test email with the saved settings' })
  test(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Body(new ZodValidationPipe(testBody)) body: z.infer<typeof testBody>,
  ) {
    return this.email.test(actor, brandId, body.to);
  }

  @Get('alerts')
  @RequirePermission('email.view')
  alerts(@Actor() actor: AdminActor, @Param('brandId', uuidPipe) brandId: string) {
    return this.email.alerts(actor, brandId);
  }

  @Put('alerts')
  @RequirePermission('email.manage')
  saveAlerts(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Body(new ZodValidationPipe(alertsSchema)) body: AlertsInput,
  ) {
    return this.email.saveAlerts(actor, brandId, body);
  }

  @Post('preview')
  @HttpCode(200)
  @RequirePermission('notifications.manage')
  @ApiOperation({ summary: 'A finished email with sample values; nothing is sent' })
  preview(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Body(new ZodValidationPipe(previewBody)) body: z.infer<typeof previewBody>,
  ) {
    return this.email.previewHtml(actor, brandId, body.subject, body.body, body.language);
  }
}

/** The default sender for staff emails and for brands without their own settings (all-brand access only). */
@ApiTags('admin-email')
@Controller({ path: 'admin/email/platform', version: '1' })
export class PlatformEmailController {
  constructor(private readonly email: EmailSettingsService) {}

  @Get()
  @RequirePermission('email.view')
  get(@Actor() actor: AdminActor) {
    return this.email.getPlatform(actor);
  }

  @Put()
  @RequirePermission('email.manage')
  save(
    @Actor() actor: AdminActor,
    @Body(new ZodValidationPipe(emailSettingsSchema)) body: EmailSettingsInput,
  ) {
    return this.email.savePlatform(actor, body);
  }

  @Post('test')
  @HttpCode(200)
  @RequirePermission('email.manage')
  test(
    @Actor() actor: AdminActor,
    @Body(new ZodValidationPipe(testBody)) body: z.infer<typeof testBody>,
  ) {
    return this.email.testPlatform(actor, body.to);
  }
}
