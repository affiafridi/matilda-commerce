import { Module } from '@nestjs/common';
import { CustomerSessionGuard } from '../customer-auth/customer-session.guard';
import { CustomerSessionService } from '../customer-auth/customer-session.service';
import {
  AdminReviewsController,
  CustomerReviewsController,
  PublicReviewsController,
} from './reviews.controllers';
import { ReviewsAccess, ReviewsService } from './reviews.service';

/** Product reviews (Phase 8 step 8.10): verified buyers write, staff approve, shoppers read. */
@Module({
  controllers: [PublicReviewsController, CustomerReviewsController, AdminReviewsController],
  providers: [ReviewsAccess, ReviewsService, CustomerSessionGuard, CustomerSessionService],
})
export class ReviewsModule {}
