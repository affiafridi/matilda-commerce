import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { APP_ENV, type Env } from '../../config/env';
import { JobsService } from '../jobs/jobs.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ProductionService } from '../production/production.service';
import { PaymentSweepsService } from './payment-sweeps.service';

export const COMMERCE_SWEEP_QUEUE = 'commerce-sweep';
const SWEEP_EVERY_MS = 60_000;

/**
 * The repeating job behind `PaymentSweepsService.sweep` (Phase 5 step 5.11): closes expired payment
 * attempts, cancels unpaid orders whose hold lapsed, marks idle carts abandoned. Same pattern as
 * the reservation expiry job: without Redis the API still starts and the sweeps simply wait.
 */
@Injectable()
export class CommerceSweepJob implements OnApplicationBootstrap {
  private readonly logger = new Logger(CommerceSweepJob.name);

  constructor(
    private readonly jobs: JobsService,
    private readonly sweeps: PaymentSweepsService,
    private readonly production: ProductionService,
    private readonly notifications: NotificationsService,
    @Inject(APP_ENV) private readonly env: Env,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (this.env.NODE_ENV === 'test') return;
    if (!this.jobs.enabled) {
      this.logger.warn('REDIS_URL is not set: order and cart sweeps are not running.');
      return;
    }
    await this.start();
  }

  async start(everyMs = SWEEP_EVERY_MS): Promise<void> {
    await this.jobs
      .queue(COMMERCE_SWEEP_QUEUE)
      .upsertJobScheduler('sweep', { every: everyMs }, { name: 'sweep' });
    this.jobs.worker(COMMERCE_SWEEP_QUEUE, async () => {
      const done = await this.sweeps.sweep();
      await this.production.planPending();
      await this.notifications.dispatch();
      await this.notifications.clearFinished();
      if (done.attempts + done.orders + done.carts > 0) {
        this.logger.log(
          `Closed ${done.attempts} attempt(s), cancelled ${done.orders} unpaid order(s), marked ${done.carts} cart(s) abandoned.`,
        );
      }
      return done;
    });
  }
}
