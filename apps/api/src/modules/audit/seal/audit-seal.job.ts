import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { APP_ENV, type Env } from '../../../config/env';
import { PrismaService } from '../../../database/prisma.service';
import { JobsService } from '../../jobs/jobs.service';
import { AuditSealer } from './audit-sealer';

export const AUDIT_SEAL_QUEUE = 'audit-seal';
const EVERY_MS = 60 * 60_000;

/**
 * Seals finished audit days (D10-08) once an hour; a run with nothing new to seal does nothing, so
 * the first run after midnight UTC (plus a 30-minute margin) seals the day and a missed night is
 * caught up later. With a job queue it runs once across all API processes; without one (local
 * development) this process runs it on a timer.
 */
@Injectable()
export class AuditSealJob implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(AuditSealJob.name);
  private readonly sealer: AuditSealer;
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly jobs: JobsService,
    prisma: PrismaService,
    @Inject(APP_ENV) private readonly env: Env,
  ) {
    this.sealer = new AuditSealer(prisma.client, env.AUDIT_SEAL_DIR);
  }

  async onApplicationBootstrap(): Promise<void> {
    if (this.env.NODE_ENV === 'test') return;
    if (this.jobs.enabled) {
      await this.jobs
        .queue(AUDIT_SEAL_QUEUE)
        .upsertJobScheduler('seal', { every: EVERY_MS }, { name: 'seal' });
      this.jobs.worker(AUDIT_SEAL_QUEUE, () => this.run());
      return;
    }
    const tick = async () => {
      if (this.running) return;
      this.running = true;
      try {
        await this.run();
      } catch {
        // Already logged; the next run tries again.
      } finally {
        this.running = false;
      }
    };
    void tick();
    this.timer = setInterval(() => void tick(), EVERY_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async run(): Promise<void> {
    try {
      const days = await this.sealer.sealPending();
      if (days.length) this.logger.log(`Audit log sealed: ${days.join(', ')}`);
    } catch (error) {
      this.logger.error(`Audit seal failed: ${String(error)}`);
      throw error;
    }
  }
}
