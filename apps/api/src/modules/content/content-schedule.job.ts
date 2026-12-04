import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { APP_ENV, type Env } from '../../config/env';
import { JobsService } from '../jobs/jobs.service';
import { ContentScheduleService } from './content-schedule.service';

export const CONTENT_SCHEDULE_QUEUE = 'content-schedule';
const SWEEP_EVERY_MS = 60_000;

/** The minute-by-minute run of `ContentScheduleService`. Tests call the service directly. */
@Injectable()
export class ContentScheduleJob implements OnApplicationBootstrap {
  private readonly logger = new Logger(ContentScheduleJob.name);

  constructor(
    private readonly jobs: JobsService,
    private readonly schedule: ContentScheduleService,
    @Inject(APP_ENV) private readonly env: Env,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (this.env.NODE_ENV === 'test') return;
    if (!this.jobs.enabled) {
      this.logger.warn('REDIS_URL is not set: scheduled publishing is not running.');
      return;
    }
    await this.start();
  }

  async start(everyMs = SWEEP_EVERY_MS): Promise<void> {
    await this.jobs
      .queue(CONTENT_SCHEDULE_QUEUE)
      .upsertJobScheduler('sweep', { every: everyMs }, { name: 'sweep' });
    this.jobs.worker(CONTENT_SCHEDULE_QUEUE, async () => {
      const done = await this.schedule.runDue();
      if (done.published + done.unpublished > 0) {
        this.logger.log(`Published ${done.published} and took down ${done.unpublished} page(s).`);
      }
      return done;
    });
  }
}
