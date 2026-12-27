import { Module } from '@nestjs/common';
import {
  AuthVerifierModule,
  DatabaseModule,
  HealthModule,
  configModule,
} from '@app/common';
import { InternalReferralController } from './referrals/internal-referral.controller';
import { InternalReplyController } from './worker/internal-reply.controller';
import { ReferralRepository } from './referrals/referral.repository';
import { ReferralService } from './referrals/referral.service';
import {
  CROP_CASE_ADAPTER,
  HttpCropCaseAdapter,
} from './worker/adapters/crop-case.adapter';
import {
  IDENTITY_ADAPTER,
  HttpIdentityAdapter,
} from './worker/adapters/identity.adapter';
import { WorkerController } from './worker/worker.controller';
import { WorkerRepository } from './worker/worker.repository';
import { WorkerService } from './worker/worker.service';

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
  controllers: [
    InternalReferralController,
    InternalReplyController,
    WorkerController,
  ],
  providers: [
    ReferralRepository,
    ReferralService,
    WorkerRepository,
    WorkerService,
    { provide: IDENTITY_ADAPTER, useClass: HttpIdentityAdapter },
    { provide: CROP_CASE_ADAPTER, useClass: HttpCropCaseAdapter },
  ],
})
export class ExpertReviewModule {}
