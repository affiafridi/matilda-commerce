import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { APP_ENV, type Env } from '../../config/env';
import { JobsService } from '../jobs/jobs.service';
import { DailySummaryService } from './daily-summary.service';

export const DAILY_SUMMARY_QUEUE = 'daily-sales-summary';
const EVERY_MS = 15 * 60_000;

/**
 * The 15-minute run of the daily sales summary (D9-08). With a job queue it runs once across all
 * API processes; without one (REDIS_URL not set) this process runs it on a timer, so reports never
 * go without past days. Tests call the service directly.
 */
@Injectable()
export class DailySummaryJob implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(DailySummaryJob.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly jobs: JobsService,
    private readonly summary: DailySummaryService,
    @Inject(APP_ENV) private readonly env: Env,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (this.env.NODE_ENV === 'test') return;
    if (!this.jobs.enabled) {
      this.logger.warn(
        'REDIS_URL is not set: the daily sales summary is rebuilt by this process every 15 minutes.',
      );
      this.startLocal();
      return;
    }
    await this.start();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async start(everyMs = EVERY_MS): Promise<void> {
    await this.jobs
      .queue(DAILY_SUMMARY_QUEUE)
      .upsertJobScheduler('rebuild', { every: everyMs }, { name: 'rebuild' });
    this.jobs.worker(DAILY_SUMMARY_QUEUE, () => this.summary.runRecent());
  }

  /** A run now (the catch-up) and then every `everyMs`; a run still working is never doubled. */
  private startLocal(everyMs = EVERY_MS): void {
    const tick = async () => {
      if (this.running) return;
      this.running = true;
      try {
        await this.summary.runRecent();
      } catch (error) {
        this.logger.error(`Daily sales summary run failed: ${String(error)}`);
      } finally {
        this.running = false;
      }
    };
    void tick();
    this.timer = setInterval(() => void tick(), everyMs);
    this.timer.unref();
  }
}
