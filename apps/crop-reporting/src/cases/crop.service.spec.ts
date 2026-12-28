import { ConfigService } from '@nestjs/config';
import { ForbiddenError, NotFoundError, ValidationError } from '@app/common';
import { CropRepository } from './crop.repository';
import {
  CropService,
  IdentityClient,
  type AiClient,
  type ReviewClient,
} from './crop.service';
import { validatePhotoBuffer } from './photo-storage';

// Valid 1x1 PNG buffer
const VALID_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

describe('validatePhotoBuffer', () => {
  it('accepts a valid 1x1 PNG and returns metadata', () => {
    const res = validatePhotoBuffer(VALID_PNG);
    expect(res.mime).toBe('image/png');
    expect(res.width).toBe(1);
    expect(res.height).toBe(1);
    expect(res.bytes).toBe(VALID_PNG.length);
    expect(res.sha256).toHaveLength(64);
  });

  it('rejects non-image bytes with 415', () => {
    expect(() => validatePhotoBuffer(Buffer.from('not-an-image'))).toThrow(
      'Choose a valid JPEG or PNG photo.',
    );
  });

  it('rejects buffers over 5 MiB with 413', () => {
    const big = Buffer.alloc(5 * 1024 * 1024 + 1, 0);
    expect(() => validatePhotoBuffer(big)).toThrow(
      'Photo exceeds 5 MiB limit.',
    );
  });
});

describe('CropService', () => {
  const farmerUser = {
    id: '00000000-0000-4000-8000-000000000001',
    role: 'farmer' as const,
  };
  const woredaA = '00000000-0000-4000-8000-000000000011';
  const woredaB = '00000000-0000-4000-8000-000000000012';
  const cropMaize = '00000000-0000-4000-8000-000000000101';
  const caseId = '00000000-0000-4000-8000-000000000021';

  const makeService = () => {
    const listAssignedLocations = jest.fn().mockResolvedValue([
      {
        regionId: '00000000-0000-4000-8000-000000000091',
        regionName: 'Oromia',
        zoneId: '00000000-0000-4000-8000-000000000092',
        zoneName: 'East Shewa',
        woredaId: woredaA,
        woredaName: "Ada'a",
      },
    ]);
    const createCase = jest.fn().mockResolvedValue({
      id: caseId,
      cropName: 'Maize',
      symptoms: 'Leaf spots',
      status: 'submitted',
      photoId: null,
      referralPending: false,
      assessment: null,
      workerReply: null,
      createdAt: '2026-12-09T09:00:00.000Z',
      referredAt: null,
    });
    const repo = {
      listAssignedLocations,
      createCase,
      updateCase: jest.fn(),
      getPhotoMeta: jest.fn().mockResolvedValue({
        id: 'photo-1',
        caseId,
        farmerId: farmerUser.id,
        woredaId: woredaA,
        storageKey: 'key.png',
        mime: 'image/png',
      }),
      requestManualReferral: jest.fn(),
    } as unknown as CropRepository;

    const identity: IdentityClient = {
      getUser: jest.fn().mockResolvedValue({
        id: farmerUser.id,
        role: 'farmer',
        woredaIds: [woredaA],
      }),
    };

    const config = new ConfigService({
      PHOTO_STORAGE_DIR: './tmp-photos-test',
    });
    return {
      service: new CropService(repo, config, identity),
      repo,
      spies: { listAssignedLocations, createCase },
    };
  };

  it('rejects creating a case in an unpermitted woreda', async () => {
    const { service } = makeService();
    await expect(
      service.createCase(farmerUser, {
        cropId: cropMaize,
        woredaId: woredaB,
        symptoms: 'Leaf spots',
      }),
    ).rejects.toThrow(ForbiddenError);
  });

  it('creates a case in a permitted woreda with optional symptoms', async () => {
    const { service, spies } = makeService();
    const res = await service.createCase(
      farmerUser,
      {
        cropId: cropMaize,
        woredaId: woredaA,
      },
      'idem-1',
    );
    expect(res.id).toBe(caseId);
    expect(spies.createCase).toHaveBeenCalledWith(
      farmerUser.id,
      cropMaize,
      woredaA,
      '',
      'idem-1',
    );
  });

  it('requires Idempotency-Key on photo upload and refer', async () => {
    const { service } = makeService();
    await expect(
      service.uploadPhoto(caseId, farmerUser, undefined, VALID_PNG),
    ).rejects.toThrow(ValidationError);
    expect(() => service.referCase(caseId, farmerUser, undefined)).toThrow(
      ValidationError,
    );
  });

  it('returns assigned hierarchical locations for the authenticated user', async () => {
    const { service, spies } = makeService();
    const res = await service.getAssignedLocations(farmerUser);
    expect(spies.listAssignedLocations).toHaveBeenCalledWith([woredaA]);
    expect(res.items).toHaveLength(1);
    expect(res.items[0]).toMatchObject({
      regionName: 'Oromia',
      zoneName: 'East Shewa',
      woredaId: woredaA,
      woredaName: "Ada'a",
    });
  });

  it('rejects a farmer with no assigned woredas (fail closed)', async () => {
    const { service } = makeService();
    const noWoredaIdentity: IdentityClient = {
      getUser: jest.fn().mockResolvedValue({
        id: farmerUser.id,
        role: 'farmer',
        woredaIds: [],
      }),
    };
    const restricted = new CropService(
      {} as unknown as CropRepository,
      new ConfigService({}),
      noWoredaIdentity,
    );
    await expect(
      restricted.createCase(farmerUser, {
        cropId: cropMaize,
        woredaId: woredaA,
      }),
    ).rejects.toThrow(ForbiddenError);
    expect(service).toBeDefined();
  });

  it('leaves the case pending when expert-review is down', async () => {
    const { repo } = makeService();
    const pending = {
      id: caseId,
      cropName: 'Maize',
      symptoms: 'Leaf spots',
      status: 'submitted' as const,
      photoId: null,
      referralPending: true,
      assessment: null,
      workerReply: null,
      createdAt: '2026-12-09T09:00:00.000Z',
      referredAt: null,
    };
    (repo.requestManualReferral as jest.Mock).mockResolvedValue(pending);
    (repo as unknown as { getReferralTarget: jest.Mock }).getReferralTarget =
      jest.fn().mockResolvedValue({
        caseId,
        farmerId: farmerUser.id,
        woredaId: woredaA,
        reason: 'farmer_requested',
      });
    const markReferralAccepted = jest.fn();
    (repo.markReferralAccepted as unknown as jest.Mock) = markReferralAccepted;
    const review: ReviewClient = {
      createReferral: jest.fn().mockRejectedValue(new Error('down')),
    };
    const service = new CropService(
      repo,
      new ConfigService({}),
      undefined,
      undefined,
      review,
    );
    const res = await service.referCase(caseId, farmerUser, 'key-1');
    expect(res.referralPending).toBe(true);
    expect(markReferralAccepted).not.toHaveBeenCalled();
  });

  it('clears the pending flag when expert-review accepts the referral', async () => {
    const { repo } = makeService();
    const pending = {
      id: caseId,
      cropName: 'Maize',
      symptoms: '',
      status: 'submitted' as const,
      photoId: null,
      referralPending: true,
      assessment: null,
      workerReply: null,
      createdAt: '2026-12-09T09:00:00.000Z',
      referredAt: null,
    };
    (repo.requestManualReferral as jest.Mock).mockResolvedValue(pending);
    (repo as unknown as { getReferralTarget: jest.Mock }).getReferralTarget =
      jest.fn().mockResolvedValue({
        caseId,
        farmerId: farmerUser.id,
        woredaId: woredaA,
        reason: 'farmer_requested',
      });
    (repo.markReferralAccepted as jest.Mock) = jest.fn().mockResolvedValue({
      ...pending,
      status: 'referred',
      referralPending: false,
    });
    const review: ReviewClient = {
      createReferral: jest.fn().mockResolvedValue({ id: 'ref-1', caseId }),
    };
    const service = new CropService(
      repo,
      new ConfigService({}),
      undefined,
      undefined,
      review,
    );
    const res = await service.referCase(caseId, farmerUser, 'key-1');
    expect(res.referralPending).toBe(false);
    expect(res.status).toBe('referred');
  });

  it('dispatches pending assessment jobs, triggers auto-referral when uncertain, and requeues when AI is down', async () => {
    const { repo } = makeService();
    const job = {
      id: 'job-1',
      attemptId: 'att-1',
      caseId,
      photoId: 'photo-1',
      cropId: cropMaize,
    };
    (
      repo as unknown as { claimAssessmentJobs: jest.Mock }
    ).claimAssessmentJobs = jest.fn().mockResolvedValue([job]);
    (
      repo as unknown as { completeAssessmentJob: jest.Mock }
    ).completeAssessmentJob = jest.fn().mockResolvedValue({
      shouldRefer: true,
      referralTarget: {
        caseId,
        farmerId: farmerUser.id,
        woredaId: woredaA,
        reason: 'ai_uncertain',
      },
    });
    (
      repo as unknown as { markAutoReferralAccepted: jest.Mock }
    ).markAutoReferralAccepted = jest.fn().mockResolvedValue(undefined);
    const requeueAssessmentJob = jest.fn().mockResolvedValue(undefined);
    (
      repo as unknown as { requeueAssessmentJob: jest.Mock }
    ).requeueAssessmentJob = requeueAssessmentJob;

    const createReferral = jest.fn().mockResolvedValue({ id: 'ref-1', caseId });
    const review: ReviewClient = { createReferral };
    const assess = jest.fn().mockResolvedValue({
      outcome: 'uncertain',
      label: null,
      confidence: 0.4,
      reason: 'Unclear photo.',
    });
    const ai: AiClient = { assess };

    const service = new CropService(
      repo,
      new ConfigService({}),
      undefined,
      undefined,
      review,
      ai,
    );
    const count = await service.processPendingAssessments(caseId);
    expect(count).toBe(1);
    expect(assess).toHaveBeenCalledWith({
      attemptId: 'att-1',
      caseId,
      photoId: 'photo-1',
      cropId: cropMaize,
    });
    expect(createReferral).toHaveBeenCalled();

    const failingAi: AiClient = {
      assess: jest.fn().mockRejectedValue(new Error('down')),
    };
    const retryService = new CropService(
      repo,
      new ConfigService({}),
      undefined,
      undefined,
      review,
      failingAi,
    );
    await retryService.processPendingAssessments(caseId);
    expect(requeueAssessmentJob).toHaveBeenCalledWith(
      'job-1',
      'AI_UNAVAILABLE',
    );
  });

  it('retries queued referral jobs and requeues when expert-review is still down', async () => {
    const { repo } = makeService();
    const claimReferralJobs = jest.fn().mockResolvedValue([
      {
        id: 'ref-job-1',
        caseId,
        farmerId: farmerUser.id,
        woredaId: woredaA,
        reason: 'farmer_requested',
      },
    ]);
    const markAutoReferralAccepted = jest.fn().mockResolvedValue(undefined);
    const requeueReferralJob = jest.fn().mockResolvedValue(undefined);
    (repo as unknown as Record<string, jest.Mock>).claimReferralJobs =
      claimReferralJobs;
    (repo as unknown as Record<string, jest.Mock>).markAutoReferralAccepted =
      markAutoReferralAccepted;
    (repo as unknown as Record<string, jest.Mock>).requeueReferralJob =
      requeueReferralJob;

    const createReferral = jest.fn().mockResolvedValue(undefined);
    const okReview: ReviewClient = {
      createReferral,
    };
    const okService = new CropService(
      repo,
      new ConfigService({}),
      undefined,
      undefined,
      okReview,
    );
    await okService.processPendingReferrals();
    expect(createReferral).toHaveBeenCalledWith({
      caseId,
      farmerId: farmerUser.id,
      woredaId: woredaA,
      reason: 'farmer_requested',
    });
    expect(markAutoReferralAccepted).toHaveBeenCalledWith(caseId);
    expect(requeueReferralJob).not.toHaveBeenCalled();

    const downReview: ReviewClient = {
      createReferral: jest.fn().mockRejectedValue(new Error('review down')),
    };
    const downService = new CropService(
      repo,
      new ConfigService({}),
      undefined,
      undefined,
      downReview,
    );
    await downService.processPendingReferrals();
    expect(requeueReferralJob).toHaveBeenCalledWith(
      'ref-job-1',
      'REVIEW_UNAVAILABLE',
    );
  });

  it('denies another farmer accessing photo metadata', async () => {
    const { service } = makeService();
    await expect(
      service.getPhotoForUser(caseId, 'photo-1', {
        id: '00000000-0000-4000-8000-000000000002',
        role: 'farmer',
      }),
    ).rejects.toThrow(NotFoundError);
  });
});
