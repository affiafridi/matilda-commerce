import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { APP_ENV, type Env } from '../../config/env';
import { JobsService } from '../jobs/jobs.service';
import { CampaignDispatchService } from './campaign-dispatch.service';

export const CAMPAIGN_QUEUE = 'campaigns';
const MINUTE_MS = 60_000;

/** Sends due campaigns and reminders each minute. Tests call the service directly. */
@Injectable()
export class CampaignJob implements OnApplicationBootstrap {
  private readonly logger = new Logger(CampaignJob.name);

  constructor(
    private readonly jobs: JobsService,
    private readonly dispatch: CampaignDispatchService,
    @Inject(APP_ENV) private readonly env: Env,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (this.env.NODE_ENV === 'test') return;
    if (!this.jobs.enabled) {
      this.logger.warn('REDIS_URL is not set: campaigns are not sent.');
      return;
    }
    await this.start();
  }

  async start(everyMs = MINUTE_MS): Promise<void> {
    await this.jobs
      .queue(CAMPAIGN_QUEUE)
      .upsertJobScheduler('sweep', { every: everyMs }, { name: 'sweep' });
    this.jobs.worker(CAMPAIGN_QUEUE, async () => ({
      ...(await this.dispatch.run()),
      forgotten: await this.dispatch.forgetRecipients(),
    }));
  }
}
