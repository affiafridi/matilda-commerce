import { Module } from '@nestjs/common';
import { ConsentService } from './consent.service';
import { HttpServerEventSender, ServerEventSender } from './event-sender';
import { PublicConsentController } from './public-consent.controller';
import { ServerEventsService } from './server-events.service';
import { TrackingAccess } from './tracking-common';
import { TrackingConfigService } from './tracking-config.service';
import { AdminTrackingController } from './tracking.controller';
import { TrackingJob } from './tracking.job';

/**
 * Tracking (Phase 7 step 7.9, docs/PHASE-7-PLAN.md): analytics and pixel settings, consent
 * records and server-side purchase events.
 */
@Module({
  controllers: [AdminTrackingController, PublicConsentController],
  providers: [
    TrackingAccess,
    TrackingConfigService,
    ConsentService,
    ServerEventsService,
    { provide: ServerEventSender, useClass: HttpServerEventSender },
    TrackingJob,
  ],
  exports: [ConsentService],
})
export class TrackingModule {}
