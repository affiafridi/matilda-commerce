import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { APP_ENV, type Env } from '../../../config/env';
import { JobsService } from '../../jobs/jobs.service';
import { FeedsService } from './feeds.service';

export const PRODUCT_FEED_QUEUE = 'product-feed';
const SIX_HOURS_MS = 6 * 3_600_000;

/** Rebuilds the switched-on feeds a few times a day. Tests call the service directly. */
@Injectable()
export class FeedJob implements OnApplicationBootstrap {
  private readonly logger = new Logger(FeedJob.name);

  constructor(
    private readonly jobs: JobsService,
    private readonly feeds: FeedsService,
    @Inject(APP_ENV) private readonly env: Env,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (this.env.NODE_ENV === 'test') return;
    if (!this.jobs.enabled) {
      this.logger.warn('REDIS_URL is not set: product feeds are not rebuilt on their own.');
      return;
    }
    await this.start();
  }

  async start(everyMs = SIX_HOURS_MS): Promise<void> {
    await this.jobs
      .queue(PRODUCT_FEED_QUEUE)
      .upsertJobScheduler('sweep', { every: everyMs }, { name: 'sweep' });
    this.jobs.worker(PRODUCT_FEED_QUEUE, async () => ({ feeds: await this.feeds.generateAll() }));
  }
}
