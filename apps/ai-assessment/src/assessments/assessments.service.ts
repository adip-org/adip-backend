import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ConflictError } from '@app/common';
import {
  AI_PROVIDER_ADAPTER,
  type AiProviderAdapter,
} from './adapters/ai-provider.adapter';
import {
  CROP_PHOTO_CLIENT,
  type CropPhotoClient,
} from './adapters/crop-photo.adapter';
import { AssessmentsRepository } from './assessments.repository';
import type {
  AssessmentRecord,
  ProviderResult,
} from './domain/assessment.types';
import type { AssessmentDto, AssessmentRequestDto } from './dto/assessment.dto';

@Injectable()
export class AssessmentsService {
  private readonly logger = new Logger(AssessmentsService.name);

  constructor(
    private readonly repo: AssessmentsRepository,
    @Inject(CROP_PHOTO_CLIENT) private readonly photos: CropPhotoClient,
    @Inject(AI_PROVIDER_ADAPTER) private readonly provider: AiProviderAdapter,
  ) {}

  async assess(req: AssessmentRequestDto): Promise<AssessmentDto> {
    const existing = await this.repo.findByAttemptId(req.attemptId);
    if (existing) {
      assertSameContext(existing, req);
      return toAssessmentDto(existing);
    }

    // External HTTP calls run outside any SQL transaction.
    const photo = await this.photos.getPhoto(
      req.caseId,
      req.photoId,
      req.attemptId,
    );

    let result: ProviderResult;
    try {
      result = await this.provider.assess({
        photo: photo.buffer,
        mime: photo.mime,
        cropId: req.cropId,
        attemptId: req.attemptId,
      });
    } catch {
      this.logger.warn(
        `assessment provider threw unexpectedly for attemptId=${req.attemptId}`,
      );
      result = {
        provider: 'unknown',
        providerRevision: 'unknown',
        outcome: 'failed',
        label: null,
        confidence: null,
        reason: 'provider_error',
      };
    }

    const saved = await this.repo.insertOrGetExisting({
      id: randomUUID(),
      attemptId: req.attemptId,
      caseId: req.caseId,
      photoId: req.photoId,
      cropId: req.cropId,
      provider: result.provider,
      providerRevision: result.providerRevision,
      outcome: result.outcome,
      label: result.label,
      confidence: result.confidence,
      reason: result.reason,
    });

    // If a concurrent request won the insert race, verify the context still matches.
    assertSameContext(saved, req);
    return toAssessmentDto(saved);
  }
}

function assertSameContext(
  record: AssessmentRecord,
  req: AssessmentRequestDto,
): void {
  if (
    record.caseId !== req.caseId ||
    record.photoId !== req.photoId ||
    record.cropId !== req.cropId
  ) {
    throw new ConflictError(
      'Attempt ID was already used with different assessment input.',
    );
  }
}

function toAssessmentDto(record: AssessmentRecord): AssessmentDto {
  return {
    outcome: record.outcome,
    label: record.label,
    confidence: record.confidence,
    reason: record.reason,
  };
}
