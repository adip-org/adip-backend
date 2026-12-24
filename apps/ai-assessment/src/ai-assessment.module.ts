import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AuthVerifierModule,
  DatabaseModule,
  HealthModule,
  configModule,
} from '@app/common';
import {
  AI_PROVIDER_ADAPTER,
  createAiProviderAdapter,
} from './assessments/adapters/ai-provider.adapter';
import {
  CROP_PHOTO_CLIENT,
  HttpCropPhotoClient,
} from './assessments/adapters/crop-photo.adapter';
import { AssessmentsController } from './assessments/assessments.controller';
import { AssessmentsRepository } from './assessments/assessments.repository';
import { AssessmentsService } from './assessments/assessments.service';

/**
 * ai-assessment service (owner: Daniel, internal only).
 * Evaluates a protected crop photo through a replaceable provider adapter
 * and persists one normalized result per attempt_id.
 */
@Module({
  imports: [
    configModule(['AI_DATABASE_URL']),
    DatabaseModule.forService('AI_DATABASE_URL'),
    AuthVerifierModule,
    HealthModule.forService('ai-assessment'),
  ],
  controllers: [AssessmentsController],
  providers: [
    AssessmentsRepository,
    AssessmentsService,
    { provide: CROP_PHOTO_CLIENT, useClass: HttpCropPhotoClient },
    {
      provide: AI_PROVIDER_ADAPTER,
      inject: [ConfigService],
      useFactory: createAiProviderAdapter,
    },
  ],
})
export class AiAssessmentModule {}
