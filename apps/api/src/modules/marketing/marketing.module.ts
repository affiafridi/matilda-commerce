import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { CampaignDispatchService } from './campaign-dispatch.service';
import { CampaignJob } from './campaign.job';
import { CampaignsService } from './campaigns.service';
import { MarketingAccess } from './marketing-common';
import { AdminCampaignsController, PublicUnsubscribeController } from './marketing.controllers';
import { UnsubscribeService } from './unsubscribe.service';

/**
 * Marketing (Phase 7 step 7.10, docs/PHASE-7-PLAN.md): campaigns to consented customers,
 * abandoned-cart reminders and unsubscribe.
 */
@Module({
  imports: [NotificationsModule],
  controllers: [AdminCampaignsController, PublicUnsubscribeController],
  providers: [
    MarketingAccess,
    UnsubscribeService,
    CampaignsService,
    CampaignDispatchService,
    CampaignJob,
  ],
})
export class MarketingModule {}
