import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { APP_ENV, type Env } from '../../config/env';
import { JobsService } from '../jobs/jobs.service';
import { EXPORTS_QUEUE, ExportsService } from './exports.service';

const SWEEP_QUEUE = 'exports-sweep';
const SWEEP_EVERY_MS = 5 * 60_000;

/**
 * Builds requested exports in the background (D9-07) and, every 5 minutes, picks up any left
 * queued by a restart and removes files past their 24 hours. Tests call the service directly.
 */
@Injectable()
export class ExportsJob implements OnApplicationBootstrap {
  private readonly logger = new Logger(ExportsJob.name);

  constructor(
    private readonly jobs: JobsService,
    private readonly exports: ExportsService,
    @Inject(APP_ENV) private readonly env: Env,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (this.env.NODE_ENV === 'test') return;
    if (!this.jobs.enabled) {
      this.logger.warn('REDIS_URL is not set: exports are built during the request instead.');
      return;
    }
    this.jobs.worker(EXPORTS_QUEUE, async (job) => {
      const { id } = job.data as { id: string };
      const done = await this.exports.build(id);
      return { id, status: done.status };
    });
    await this.jobs
      .queue(SWEEP_QUEUE)
      .upsertJobScheduler('sweep', { every: SWEEP_EVERY_MS }, { name: 'sweep' });
    this.jobs.worker(SWEEP_QUEUE, () => this.exports.sweep());
    this.exports.useBackground();
  }
}
