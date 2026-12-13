import { Module } from '@nestjs/common';
import {
  AuthVerifierModule,
  DatabaseModule,
  HealthModule,
  configModule,
} from '@app/common';
import { InternalReferralController } from './referrals/internal-referral.controller';
import { ReferralRepository } from './referrals/referral.repository';
import { ReferralService } from './referrals/referral.service';

/**
 * expert-review service (owner: Eyobed).
 * Owns referrals, replies and the WorkerReplied outbox. Case and photo
 * data stay in crop reporting and are read through its HTTP API.
 */
@Module({
  imports: [
    configModule(['REVIEW_DATABASE_URL', 'JWT_PUBLIC_KEY']),
    DatabaseModule.forService('REVIEW_DATABASE_URL'),
    AuthVerifierModule,
    HealthModule.forService('expert-review'),
  ],
  controllers: [InternalReferralController],
  providers: [ReferralRepository, ReferralService],
})
export class ExpertReviewModule {}
