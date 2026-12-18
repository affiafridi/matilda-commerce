import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { APP_ENV, type Env } from '../../config/env';
import { JobsService } from '../jobs/jobs.service';
import { DailySummaryService } from './daily-summary.service';

export const DAILY_SUMMARY_QUEUE = 'daily-sales-summary';
const EVERY_MS = 15 * 60_000;

/** The 15-minute run of the daily sales summary (D9-08). Tests call the service directly. */
@Injectable()
export class DailySummaryJob implements OnApplicationBootstrap {
  private readonly logger = new Logger(DailySummaryJob.name);

  constructor(
    private readonly jobs: JobsService,
    private readonly summary: DailySummaryService,
    @Inject(APP_ENV) private readonly env: Env,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (this.env.NODE_ENV === 'test') return;
    if (!this.jobs.enabled) {
      this.logger.warn('REDIS_URL is not set: the daily sales summary is not being rebuilt.');
      return;
    }
    await this.start();
  }

  async start(everyMs = EVERY_MS): Promise<void> {
    await this.jobs
      .queue(DAILY_SUMMARY_QUEUE)
      .upsertJobScheduler('rebuild', { every: everyMs }, { name: 'rebuild' });
    this.jobs.worker(DAILY_SUMMARY_QUEUE, () => this.summary.runRecent());
  }
}
