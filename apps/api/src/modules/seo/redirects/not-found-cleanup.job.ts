import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { APP_ENV, type Env } from '../../../config/env';
import { JobsService } from '../../jobs/jobs.service';
import { VisitorPathsService } from './visitor-paths.service';

export const NOT_FOUND_CLEANUP_QUEUE = 'not-found-cleanup';
const DAILY_MS = 86_400_000;

/** The daily run that trims the log of missing addresses. Tests call the service directly. */
@Injectable()
export class NotFoundCleanupJob implements OnApplicationBootstrap {
  private readonly logger = new Logger(NotFoundCleanupJob.name);

  constructor(
    private readonly jobs: JobsService,
    private readonly paths: VisitorPathsService,
    @Inject(APP_ENV) private readonly env: Env,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (this.env.NODE_ENV === 'test') return;
    if (!this.jobs.enabled) {
      this.logger.warn('REDIS_URL is not set: the missing address log is not being trimmed.');
      return;
    }
    await this.start();
  }

  async start(everyMs = DAILY_MS): Promise<void> {
    await this.jobs
      .queue(NOT_FOUND_CLEANUP_QUEUE)
      .upsertJobScheduler('sweep', { every: everyMs }, { name: 'sweep' });
    this.jobs.worker(NOT_FOUND_CLEANUP_QUEUE, async () => {
      const forgotten = await this.paths.forgetOld();
      if (forgotten > 0) this.logger.log(`Forgot ${forgotten} missing address(es).`);
      return { forgotten };
    });
  }
}
