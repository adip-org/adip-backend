import { Module } from '@nestjs/common';
import {
  AuthVerifierModule,
  DatabaseModule,
  HealthModule,
  configModule,
} from '@app/common';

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
})
export class ExpertReviewModule {}
