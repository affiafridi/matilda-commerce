import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { APP_ENV, type Env } from '../../config/env';
import { JobsService } from '../jobs/jobs.service';
import { ConsentService } from './consent.service';
import { ServerEventsService } from './server-events.service';

export const SERVER_EVENTS_QUEUE = 'server-events';
export const CONSENT_RETENTION_QUEUE = 'consent-retention';
const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

/** Sends purchase events each minute and ages out old consent daily. Tests call the services. */
@Injectable()
export class TrackingJob implements OnApplicationBootstrap {
  private readonly logger = new Logger(TrackingJob.name);

  constructor(
    private readonly jobs: JobsService,
    private readonly events: ServerEventsService,
    private readonly consent: ConsentService,
    @Inject(APP_ENV) private readonly env: Env,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (this.env.NODE_ENV === 'test') return;
    if (!this.jobs.enabled) {
      this.logger.warn('REDIS_URL is not set: purchase events are not sent and consent not aged.');
      return;
    }
    await this.start();
  }

  async start(): Promise<void> {
    await this.jobs
      .queue(SERVER_EVENTS_QUEUE)
      .upsertJobScheduler('sweep', { every: MINUTE_MS }, { name: 'sweep' });
    this.jobs.worker(SERVER_EVENTS_QUEUE, async () => ({
      queued: await this.events.plan(),
      ...(await this.events.dispatch()),
    }));
    await this.jobs
      .queue(CONSENT_RETENTION_QUEUE)
      .upsertJobScheduler('sweep', { every: DAY_MS }, { name: 'sweep' });
    this.jobs.worker(CONSENT_RETENTION_QUEUE, async () => ({
      removed: await this.consent.purge(),
    }));
  }
}
