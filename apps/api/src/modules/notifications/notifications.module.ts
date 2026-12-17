import { Module } from '@nestjs/common';
import { CustomerSessionGuard } from '../customer-auth/customer-session.guard';
import { CustomerSessionService } from '../customer-auth/customer-session.service';
import { IamModule } from '../iam/iam.module';
import { EmailChannelAdapter, InAppChannelAdapter } from './channel-adapters';
import { EmailComposer } from './email-composer.service';
import { EmailController, PlatformEmailController } from './email.controller';
import { EmailSettingsService } from './email-settings.service';
import {
  CustomerNotificationsController,
  NotificationsController,
} from './notifications.controller';
import { NotificationsAccess, NotificationsService } from './notifications.service';

/**
 * Notifications (Phase 6 step 6.10, docs/PHASE-6-PLAN.md): the outbox that domain code writes into,
 * the dispatcher with retries, email and in-app channels, versioned templates and the delivery log.
 * WhatsApp and SMS join by adding a channel adapter when providers are chosen.
 */
@Module({
  imports: [IamModule],
  controllers: [
    NotificationsController,
    CustomerNotificationsController,
    EmailController,
    PlatformEmailController,
  ],
  providers: [
    NotificationsAccess,
    NotificationsService,
    EmailChannelAdapter,
    InAppChannelAdapter,
    EmailComposer,
    EmailSettingsService,
    CustomerSessionService,
    CustomerSessionGuard,
  ],
  exports: [NotificationsService, EmailComposer],
})
export class NotificationsModule {}
