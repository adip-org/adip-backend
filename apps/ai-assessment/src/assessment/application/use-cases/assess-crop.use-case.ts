import { Inject, Injectable } from '@nestjs/common';
import { ConflictError } from '@app/common';
import {
  DEFAULT_CONFIDENCE_POLICY,
  evaluatePrediction,
} from '../../domain/assessment-policy';
import type {
  AssessmentRecord,
  AssessmentRequest,
  AssessmentResult,
  ConfidencePolicy,
  RawAiPrediction,
} from '../../domain/assessment.types';
import {
  AI_VISION_PROVIDER,
  type AiVisionProviderPort,
} from '../ports/ai-vision-provider.port';
import {
  ASSESSMENT_REPOSITORY,
  type AssessmentRepositoryPort,
} from '../ports/assessment-repository.port';
import { CROP_PHOTO_PORT, type CropPhotoPort } from '../ports/crop-photo.port';

export const CONFIDENCE_POLICY = Symbol('CONFIDENCE_POLICY');

@Injectable()
export class AssessCropUseCase {
  constructor(
    @Inject(AI_VISION_PROVIDER)
    private readonly aiProvider: AiVisionProviderPort,
    @Inject(CROP_PHOTO_PORT)
    private readonly photoPort: CropPhotoPort,
    @Inject(ASSESSMENT_REPOSITORY)
    private readonly repository: AssessmentRepositoryPort,
    @Inject(CONFIDENCE_POLICY)
    private readonly policy: ConfidencePolicy = DEFAULT_CONFIDENCE_POLICY,
  ) {}

  async execute(request: AssessmentRequest): Promise<AssessmentResult> {
    const existing = await this.repository.findByAttemptId(request.attemptId);
    if (existing) {
      if (
        existing.caseId !== request.caseId ||
        existing.photoId !== request.photoId ||
        existing.cropId !== request.cropId
      ) {
        throw new ConflictError(
          'Attempt ID reused with different case metadata.',
        );
      }
      return existing.result;
    }

    const photo = await this.photoPort.getAuthorizedPhoto({
      caseId: request.caseId,
      photoId: request.photoId,
      attemptId: request.attemptId,
    });

    let prediction: RawAiPrediction;
    try {
      prediction = await this.aiProvider.analyzeCropPhoto({
        caseId: request.caseId,
        cropId: request.cropId,
        photo,
      });
    } catch {
      prediction = {
        status: 'failed',
        label: null,
        confidence: null,
        reason: 'AI provider request failed.',
        provider: this.aiProvider.providerName,
        model: this.aiProvider.modelName,
      };
    }

    const result = evaluatePrediction(prediction, this.policy);
    const record: AssessmentRecord = {
      attemptId: request.attemptId,
      caseId: request.caseId,
      photoId: request.photoId,
      cropId: request.cropId,
      provider: prediction.provider,
      model: prediction.model,
      result,
      createdAt: new Date().toISOString(),
    };

    const persisted = await this.repository.save(record);
    return persisted.result;
  }
}
