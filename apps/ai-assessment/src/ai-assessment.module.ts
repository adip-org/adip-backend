import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthVerifierModule, HealthModule, configModule } from '@app/common';
import { AI_VISION_PROVIDER } from './assessment/application/ports/ai-vision-provider.port';
import { ASSESSMENT_REPOSITORY } from './assessment/application/ports/assessment-repository.port';
import { CROP_PHOTO_PORT } from './assessment/application/ports/crop-photo.port';
import {
  AssessCropUseCase,
  CONFIDENCE_POLICY,
} from './assessment/application/use-cases/assess-crop.use-case';
import { HttpCropPhotoAdapter } from './assessment/infrastructure/adapters/crop-reporting/http-crop-photo.adapter';
import { InMemoryAssessmentRepository } from './assessment/infrastructure/adapters/persistence/in-memory-assessment.repository';
import { PgAssessmentRepository } from './assessment/infrastructure/adapters/persistence/pg-assessment.repository';
import { createAiVisionProvider } from './assessment/infrastructure/adapters/providers/ai-provider.factory';
import {
  AI_CONFIG,
  type AiConfig,
  loadAiConfig,
} from './assessment/infrastructure/config/ai-config';
import { InternalAssessmentsController } from './assessment/infrastructure/http/internal-assessments.controller';

/**
 * ai-assessment service (Hexagonal Architecture: Domain / Application / Infrastructure).
 * Configures and validates AI_PROVIDER, AI_MODEL, AI_TIMEOUT_MS, and AI_API_KEY at startup.
 */
@Module({
  imports: [
    configModule(['AI_PROVIDER', 'AI_MODEL', 'AI_TIMEOUT_MS', 'AI_API_KEY']),
    AuthVerifierModule,
    HealthModule.forService('ai-assessment'),
  ],
  controllers: [InternalAssessmentsController],
  providers: [
    {
      provide: AI_CONFIG,
      inject: [ConfigService],
      useFactory: (config: ConfigService): AiConfig => loadAiConfig(config),
    },
    {
      provide: CONFIDENCE_POLICY,
      inject: [AI_CONFIG],
      useFactory: (aiConfig: AiConfig) => ({
        minConfidence: aiConfig.minConfidence,
      }),
    },
    {
      provide: AI_VISION_PROVIDER,
      inject: [AI_CONFIG],
      useFactory: (aiConfig: AiConfig) => createAiVisionProvider(aiConfig),
    },
    {
      provide: CROP_PHOTO_PORT,
      useClass: HttpCropPhotoAdapter,
    },
    {
      provide: ASSESSMENT_REPOSITORY,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const dbUrl = config.get<string>('AI_DATABASE_URL')?.trim();
        return dbUrl
          ? new PgAssessmentRepository(dbUrl)
          : new InMemoryAssessmentRepository();
      },
    },
    AssessCropUseCase,
  ],
})
export class AiAssessmentModule {}
