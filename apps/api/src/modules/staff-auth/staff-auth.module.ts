import { Global, Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import type { Request } from 'express';
import { APP_ENV, type Env } from '../../config/env';
import { isStorefrontRead, limitTracker } from '../tenancy/host';
import { AdminMeController } from './admin-me.controller';
import { AuthAttemptService } from './attempt.service';
import { PasswordService } from './password.service';
import { StaffSessionService } from './session.service';
import { StaffAuthController } from './staff-auth.controller';
import { StaffAuthService } from './staff-auth.service';
import { TotpService } from './totp.service';

@Global()
@Module({
  // In-memory counters are per API instance; a shared store (Redis) replaces them when scaling out.
  imports: [
    NotificationsModule,
    ThrottlerModule.forRootAsync({
      inject: [APP_ENV],
      useFactory: (env: Env) => ({
        throttlers: [{ ttl: 60_000, limit: 300 }],
        getTracker: (req) => {
          const { headers, ip } = req as Request;
          return limitTracker(headers, ip ?? '', env.TRUSTED_PROXY_SECRET);
        },
        skipIf: (context) => {
          const req = context.switchToHttp().getRequest<Request>();
          return isStorefrontRead(req.method, req.headers, env.TRUSTED_PROXY_SECRET);
        },
      }),
    }),
  ],
  controllers: [StaffAuthController, AdminMeController],
  providers: [
    PasswordService,
    TotpService,
    AuthAttemptService,
    StaffSessionService,
    StaffAuthService,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
  exports: [StaffSessionService, StaffAuthService, PasswordService, AuthAttemptService],
})
export class StaffAuthModule {}
