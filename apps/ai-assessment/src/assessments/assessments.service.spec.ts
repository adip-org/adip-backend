import {
  ConflictError,
  DependencyUnavailableError,
  NotFoundError,
} from '@app/common';
import type { CropPhotoClient } from './adapters/crop-photo.adapter';
import type { AiProviderAdapter } from './adapters/ai-provider.adapter';
import type { AssessmentsRepository } from './assessments.repository';
import { AssessmentsService } from './assessments.service';
import type {
  AssessmentRecord,
  PhotoPayload,
  ProviderResult,
} from './domain/assessment.types';
import type { AssessmentRequestDto } from './dto/assessment.dto';

const CASE_A = '00000000-0000-4000-8000-000000000021';
const PHOTO_A = '00000000-0000-4000-8000-000000000201';
const CROP_MAIZE = '00000000-0000-4000-8000-000000000101';
const CROP_TOMATO = '00000000-0000-4000-8000-000000000102';
const ATTEMPT_1 = '00000000-0000-4000-8000-000000000301';

const req: AssessmentRequestDto = {
  attemptId: ATTEMPT_1,
  caseId: CASE_A,
  photoId: PHOTO_A,
  cropId: CROP_MAIZE,
};

const samplePhoto: PhotoPayload = {
  buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
  mime: 'image/png',
};

function makeRecord(
  overrides: Partial<AssessmentRecord> = {},
): AssessmentRecord {
  return {
    id: '00000000-0000-4000-8000-000000000401',
    attemptId: ATTEMPT_1,
    caseId: CASE_A,
    photoId: PHOTO_A,
    cropId: CROP_MAIZE,
    provider: 'fake-deterministic',
    providerRevision: '0.1.0',
    outcome: 'successful',
    label: 'Maize common rust',
    confidence: 0.87,
    reason: null,
    createdAt: new Date('2026-12-24T12:00:00Z'),
    ...overrides,
  };
}

describe('AssessmentsService', () => {
  let findByAttemptId: jest.Mock;
  let insertOrGetExisting: jest.Mock;
  let getPhoto: jest.Mock;
  let assess: jest.Mock;
  let service: AssessmentsService;

  beforeEach(() => {
    findByAttemptId = jest.fn();
    insertOrGetExisting = jest.fn();
    getPhoto = jest.fn().mockResolvedValue(samplePhoto);
    assess = jest.fn();

    const repo = {
      findByAttemptId,
      insertOrGetExisting,
    } as unknown as AssessmentsRepository;
    const photos: CropPhotoClient = { getPhoto };
    const provider: AiProviderAdapter = { assess };

    service = new AssessmentsService(repo, photos, provider);
  });

  it('fetches the protected photo, runs the provider, persists, and returns normalized DTO', async () => {
    const providerResult: ProviderResult = {
      provider: 'http-vision',
      providerRevision: '1.2.0',
      outcome: 'successful',
      label: 'Maize common rust',
      confidence: 0.88,
      reason: null,
    };
    findByAttemptId.mockResolvedValue(null);
    assess.mockResolvedValue(providerResult);
    insertOrGetExisting.mockImplementation((rec: AssessmentRecord) =>
      Promise.resolve({
        ...rec,
        createdAt: new Date('2026-12-24T12:00:00Z'),
      }),
    );

    const res = await service.assess(req);

    expect(getPhoto).toHaveBeenCalledWith(CASE_A, PHOTO_A, ATTEMPT_1);
    expect(assess).toHaveBeenCalledWith({
      photo: samplePhoto.buffer,
      mime: samplePhoto.mime,
      cropId: CROP_MAIZE,
      attemptId: ATTEMPT_1,
    });
    expect(insertOrGetExisting).toHaveBeenCalledWith(
      expect.objectContaining({
        attemptId: ATTEMPT_1,
        caseId: CASE_A,
        photoId: PHOTO_A,
        cropId: CROP_MAIZE,
        provider: 'http-vision',
        providerRevision: '1.2.0',
        outcome: 'successful',
        label: 'Maize common rust',
        confidence: 0.88,
        reason: null,
      }),
    );
    expect(res).toEqual({
      outcome: 'successful',
      label: 'Maize common rust',
      confidence: 0.88,
      reason: null,
    });
    expect(Object.keys(res).sort()).toEqual([
      'confidence',
      'label',
      'outcome',
      'reason',
    ]);
  });

  it.each([
    [
      'uncertain',
      {
        provider: 'http-vision',
        providerRevision: '1.0.0',
        outcome: 'uncertain' as const,
        label: 'Possible leaf blight',
        confidence: 0.42,
        reason: 'low_confidence',
      },
    ],
    [
      'unsupported',
      {
        provider: 'http-vision',
        providerRevision: '1.0.0',
        outcome: 'unsupported' as const,
        label: null,
        confidence: null,
        reason: 'unsupported_crop',
      },
    ],
    [
      'failed',
      {
        provider: 'http-vision',
        providerRevision: '1.0.0',
        outcome: 'failed' as const,
        label: null,
        confidence: null,
        reason: 'provider_timeout',
      },
    ],
  ])(
    'persists and returns normalized %s outcome',
    async (_name, providerResult) => {
      findByAttemptId.mockResolvedValue(null);
      assess.mockResolvedValue(providerResult);
      insertOrGetExisting.mockImplementation((rec: AssessmentRecord) =>
        Promise.resolve({
          ...rec,
          createdAt: new Date(),
        }),
      );

      const res = await service.assess(req);
      expect(res).toEqual({
        outcome: providerResult.outcome,
        label: providerResult.label,
        confidence: providerResult.confidence,
        reason: providerResult.reason,
      });
    },
  );

  it('replays the stored assessment without calling photo or provider when attemptId matches', async () => {
    findByAttemptId.mockResolvedValue(makeRecord());

    const res = await service.assess(req);

    expect(getPhoto).not.toHaveBeenCalled();
    expect(assess).not.toHaveBeenCalled();
    expect(insertOrGetExisting).not.toHaveBeenCalled();
    expect(res).toEqual({
      outcome: 'successful',
      label: 'Maize common rust',
      confidence: 0.87,
      reason: null,
    });
  });

  it('throws ConflictError when attemptId is reused with different context', async () => {
    findByAttemptId.mockResolvedValue(makeRecord({ cropId: CROP_TOMATO }));

    await expect(service.assess(req)).rejects.toBeInstanceOf(ConflictError);
    expect(getPhoto).not.toHaveBeenCalled();
    expect(assess).not.toHaveBeenCalled();
  });

  it('returns winning row on concurrent insert race with matching context', async () => {
    findByAttemptId.mockResolvedValue(null);
    assess.mockResolvedValue({
      provider: 'http-vision',
      providerRevision: '1.0.0',
      outcome: 'uncertain',
      label: null,
      confidence: 0.4,
      reason: 'low_confidence',
    });
    insertOrGetExisting.mockResolvedValue(
      makeRecord({
        outcome: 'successful',
        label: 'Maize rust',
        confidence: 0.91,
      }),
    );

    const res = await service.assess(req);
    expect(res).toEqual({
      outcome: 'successful',
      label: 'Maize rust',
      confidence: 0.91,
      reason: null,
    });
  });

  it('throws ConflictError on concurrent insert race with different context', async () => {
    findByAttemptId.mockResolvedValue(null);
    assess.mockResolvedValue({
      provider: 'http-vision',
      providerRevision: '1.0.0',
      outcome: 'failed',
      label: null,
      confidence: null,
      reason: 'provider_error',
    });
    insertOrGetExisting.mockResolvedValue(makeRecord({ cropId: CROP_TOMATO }));

    await expect(service.assess(req)).rejects.toBeInstanceOf(ConflictError);
  });

  it('normalizes an unexpected provider throw to a persisted failed outcome', async () => {
    findByAttemptId.mockResolvedValue(null);
    assess.mockRejectedValue(new Error('secret vendor trace'));
    insertOrGetExisting.mockImplementation((rec: AssessmentRecord) =>
      Promise.resolve({
        ...rec,
        createdAt: new Date(),
      }),
    );

    const res = await service.assess(req);
    expect(res).toEqual({
      outcome: 'failed',
      label: null,
      confidence: null,
      reason: 'provider_error',
    });
  });

  it('propagates NotFoundError when protected photo cannot be accessed', async () => {
    findByAttemptId.mockResolvedValue(null);
    getPhoto.mockRejectedValue(new NotFoundError());

    await expect(service.assess(req)).rejects.toBeInstanceOf(NotFoundError);
    expect(assess).not.toHaveBeenCalled();
    expect(insertOrGetExisting).not.toHaveBeenCalled();
  });

  it('propagates DependencyUnavailableError when crop-reporting is unavailable', async () => {
    findByAttemptId.mockResolvedValue(null);
    getPhoto.mockRejectedValue(new DependencyUnavailableError());

    await expect(service.assess(req)).rejects.toBeInstanceOf(
      DependencyUnavailableError,
    );
    expect(assess).not.toHaveBeenCalled();
    expect(insertOrGetExisting).not.toHaveBeenCalled();
  });
});
