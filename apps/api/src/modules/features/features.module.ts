import { Module } from '@nestjs/common';
import { FeaturesController } from './features.controller';
import { FeaturesAccess, FeaturesService } from './features.service';

/** Feature switches: which storefront features are on for each brand. */
@Module({
  controllers: [FeaturesController],
  providers: [FeaturesAccess, FeaturesService],
})
export class FeaturesModule {}
