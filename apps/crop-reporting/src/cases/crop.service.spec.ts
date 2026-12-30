import { ConfigService } from '@nestjs/config';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '@app/common';
import { CropRepository } from './crop.repository';
import {
  CropService,
  IdentityClient,
  type AiClient,
  type ReviewClient,
} from './crop.service';
import {
  photoPublicId,
  validatePhotoBuffer,
  type PhotoStorage,
} from './photo-storage';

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
      'Choose a valid JPEG, PNG, WebP or HEIC photo.',
    );
  });

  it('rejects buffers over 15 MiB with 413', () => {
    const big = Buffer.alloc(15 * 1024 * 1024 + 1, 0);
    expect(() => validatePhotoBuffer(big)).toThrow(
      'Photo exceeds 15 MiB limit.',
    );
  });

  it('accepts a large-dimension JPEG (no 1600px intake cap)', () => {
    // Minimal JPEG: SOI, APP0, SOF0 with 4032x3024, EOI.
    const jpeg = Buffer.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
      0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11,
      0x08, 0x0b, 0xd0, 0x0f, 0xc0, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01,
      0x03, 0x11, 0x01, 0xff, 0xd9,
    ]);
    const res = validatePhotoBuffer(jpeg);
    expect(res.mime).toBe('image/jpeg');
    expect(res.width).toBe(4032);
    expect(res.height).toBe(3024);
  });

  it('accepts WebP (VP8X) and HEIC by sniffing the header', () => {
    const webp = Buffer.alloc(30);
    webp.write('RIFF', 0, 'ascii');
    webp.write('WEBP', 8, 'ascii');
    webp.write('VP8X', 12, 'ascii');
    webp.writeUIntLE(1919, 24, 3); // width - 1
    webp.writeUIntLE(1079, 27, 3); // height - 1
    const webpRes = validatePhotoBuffer(webp);
    expect(webpRes.mime).toBe('image/webp');
    expect(webpRes.width).toBe(1920);
    expect(webpRes.height).toBe(1080);

    const heic = Buffer.alloc(24);
    heic.writeUInt32BE(24, 0);
    heic.write('ftyp', 4, 'ascii');
    heic.write('heic', 8, 'ascii');
    const heicRes = validatePhotoBuffer(heic);
    expect(heicRes.mime).toBe('image/heic');
    expect(heicRes.width).toBe(0); // stored dims come from Cloudinary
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
        publicId: 'adip/cases/case/photo-1',
        secureUrl:
          'https://res.cloudinary.com/demo/image/upload/adip/cases/case/photo-1.jpg',
        mime: 'image/jpeg',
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

    const config = new ConfigService({});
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
      getReferralState: jest
        .fn()
        .mockResolvedValue({ exists: false, status: null, opened: false }),
      cancelReferral: jest.fn().mockResolvedValue(undefined),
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
      getReferralState: jest
        .fn()
        .mockResolvedValue({ exists: false, status: null, opened: false }),
      cancelReferral: jest.fn().mockResolvedValue(undefined),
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
    const review: ReviewClient = {
      createReferral,
      getReferralState: jest
        .fn()
        .mockResolvedValue({ exists: false, status: null, opened: false }),
      cancelReferral: jest.fn().mockResolvedValue(undefined),
    };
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
      getReferralState: jest
        .fn()
        .mockResolvedValue({ exists: false, status: null, opened: false }),
      cancelReferral: jest.fn().mockResolvedValue(undefined),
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
      getReferralState: jest
        .fn()
        .mockResolvedValue({ exists: false, status: null, opened: false }),
      cancelReferral: jest.fn().mockResolvedValue(undefined),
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

  describe('uploadPhoto with Cloudinary storage', () => {
    const storedFor = (publicId: string) => ({
      publicId,
      secureUrl: `https://res.cloudinary.com/demo/image/upload/${publicId}.jpg`,
      mime: 'image/jpeg' as const,
      bytes: 1234,
      width: 1600,
      height: 1200,
    });

    const makeUploadService = () => {
      const { repo } = makeService();
      const checkPhotoUpload = jest.fn().mockResolvedValue(null);
      const attachPhotoAndQueueAssessment = jest
        .fn()
        .mockImplementation(
          (_caseId: string, _farmerId: string, _key: string, photoId: string) =>
            Promise.resolve({
              id: caseId,
              cropName: 'Maize',
              symptoms: '',
              status: 'submitted',
              photoId,
              photoIds: [photoId],
              referralPending: false,
              assessment: null,
              workerReply: null,
              createdAt: '2026-12-09T09:00:00.000Z',
              referredAt: null,
            }),
        );
      Object.assign(repo, { checkPhotoUpload, attachPhotoAndQueueAssessment });
      const upload = jest.fn<
        Promise<ReturnType<typeof storedFor>>,
        [string, Buffer]
      >((publicId) => Promise.resolve(storedFor(publicId)));
      const deletePhoto = jest.fn<Promise<void>, [string]>(() =>
        Promise.resolve(undefined),
      );
      const download = jest.fn<Promise<Buffer>, [string]>(() =>
        Promise.resolve(Buffer.from('jpeg-bytes')),
      );
      const storage: PhotoStorage = {
        upload,
        delete: deletePhoto,
        download,
      };
      const service = new CropService(
        repo,
        new ConfigService({}),
        undefined,
        undefined,
        undefined,
        undefined,
        storage,
      );
      return {
        service,
        repo,
        storage,
        upload,
        deletePhoto,
        download,
        checkPhotoUpload,
        attachPhotoAndQueueAssessment,
      };
    };

    it('uploads to the deterministic public_id and attaches stored metadata', async () => {
      const { service, upload, deletePhoto, attachPhotoAndQueueAssessment } =
        makeUploadService();

      const res = await service.uploadPhoto(
        caseId,
        farmerUser,
        'key-1',
        VALID_PNG,
      );

      expect(res.photoId).toBeTruthy();
      const publicId = photoPublicId(caseId, res.photoId as string);
      expect(upload).toHaveBeenCalledWith(publicId, VALID_PNG);
      expect(attachPhotoAndQueueAssessment).toHaveBeenCalledWith(
        caseId,
        farmerUser.id,
        'key-1',
        res.photoId,
        storedFor(publicId),
        expect.objectContaining({ mime: 'image/png' }),
      );
      expect(deletePhoto).not.toHaveBeenCalled();
      // The secure_url never reaches the DTO.
      expect(JSON.stringify(res)).not.toContain('cloudinary');
    });

    it('returns an idempotent replay without uploading again', async () => {
      const { service, upload, checkPhotoUpload } = makeUploadService();
      const replay = {
        id: caseId,
        cropName: 'Maize',
        symptoms: '',
        status: 'submitted' as const,
        photoId: 'photo-1',
        photoIds: ['photo-1'],
        referralPending: false,
        assessment: null,
        workerReply: null,
        createdAt: '2026-12-09T09:00:00.000Z',
        referredAt: null,
      };
      checkPhotoUpload.mockResolvedValue(replay);

      const res = await service.uploadPhoto(
        caseId,
        farmerUser,
        'key-1',
        VALID_PNG,
      );

      expect(res).toBe(replay);
      expect(upload).not.toHaveBeenCalled();
    });

    it('delivers the queued re-referral after a clearer-photo resubmission', async () => {
      const { service, attachPhotoAndQueueAssessment } = makeUploadService();
      attachPhotoAndQueueAssessment.mockImplementation(
        (_caseId: string, _farmerId: string, _key: string, photoId: string) =>
          Promise.resolve({
            id: caseId,
            cropName: 'Maize',
            symptoms: '',
            status: 'submitted',
            photoId,
            photoIds: ['photo-1', photoId],
            referralPending: true,
            assessment: null,
            workerReply: null,
            createdAt: '2026-12-09T09:00:00.000Z',
            referredAt: null,
          }),
      );
      const deliver = jest
        .spyOn(service, 'processPendingReferrals')
        .mockResolvedValue(undefined);

      const res = await service.uploadPhoto(
        caseId,
        farmerUser,
        'key-resubmit',
        VALID_PNG,
      );

      expect(res.referralPending).toBe(true);
      expect(deliver).toHaveBeenCalledTimes(1);
    });

    it('accepts an additional photo and keeps the uploaded asset (CR-013)', async () => {
      const { service, deletePhoto, attachPhotoAndQueueAssessment } =
        makeUploadService();
      attachPhotoAndQueueAssessment.mockImplementation(
        (_caseId: string, _farmerId: string, _key: string, photoId: string) =>
          Promise.resolve({
            id: caseId,
            cropName: 'Maize',
            symptoms: '',
            status: 'assessed',
            photoId,
            photoIds: ['photo-1', photoId],
            referralPending: false,
            assessment: {
              outcome: 'successful',
              label: 'Leaf spot',
              confidence: 0.8,
              reason: null,
            },
            workerReply: null,
            createdAt: '2026-12-09T09:00:00.000Z',
            referredAt: null,
          }),
      );

      const res = await service.uploadPhoto(
        caseId,
        farmerUser,
        'key-2',
        VALID_PNG,
      );

      expect(res.photoIds).toHaveLength(2);
      expect(res.photoIds[0]).toBe('photo-1');
      expect(res.photoId).toBe(res.photoIds[1]);
      expect(deletePhoto).not.toHaveBeenCalled();
    });

    it('does not upload when the case already has 5 photos (CR-013)', async () => {
      const { service, upload, checkPhotoUpload } = makeUploadService();
      checkPhotoUpload.mockRejectedValue(
        new Error('This case already has the maximum of 5 photos.'),
      );

      await expect(
        service.uploadPhoto(caseId, farmerUser, 'key-6', VALID_PNG),
      ).rejects.toThrow('maximum of 5 photos');
      expect(upload).not.toHaveBeenCalled();
    });

    it('deletes the uploaded asset when the DB attach fails', async () => {
      const { service, upload, deletePhoto, attachPhotoAndQueueAssessment } =
        makeUploadService();
      attachPhotoAndQueueAssessment.mockRejectedValue(new Error('constraint'));

      await expect(
        service.uploadPhoto(caseId, farmerUser, 'key-1', VALID_PNG),
      ).rejects.toThrow('constraint');

      expect(upload).toHaveBeenCalledTimes(1);
      const publicId = upload.mock.calls[0][0];
      expect(publicId).toMatch(
        new RegExp(`^adip/cases/${caseId}/[0-9a-f-]{36}$`),
      );
      expect(deletePhoto).toHaveBeenCalledWith(publicId);
    });

    it('proxies photo bytes from storage for the owning farmer', async () => {
      const { service, storage, download } = makeUploadService();
      const { repo } = makeService();
      Object.assign(repo, {
        getPhotoMeta: jest.fn().mockResolvedValue({
          id: 'photo-1',
          caseId,
          farmerId: farmerUser.id,
          woredaId: woredaA,
          publicId: 'adip/cases/case/photo-1',
          secureUrl:
            'https://res.cloudinary.com/demo/image/upload/adip/cases/case/photo-1.jpg',
          mime: 'image/jpeg',
        }),
      });
      const withRepo = new CropService(
        repo,
        new ConfigService({}),
        undefined,
        undefined,
        undefined,
        undefined,
        storage,
      );
      expect(service).toBeDefined();

      const res = await withRepo.getPhotoForUser(caseId, 'photo-1', farmerUser);

      expect(download).toHaveBeenCalledWith(
        'https://res.cloudinary.com/demo/image/upload/adip/cases/case/photo-1.jpg',
      );
      expect(res.buffer).toEqual(Buffer.from('jpeg-bytes'));
      expect(res.mime).toBe('image/jpeg');
    });
  });
  describe('edit/delete before worker opens referral (CR-007)', () => {
    const baseCase = {
      id: caseId,
      cropName: 'Maize',
      symptoms: 'Leaf spots',
      status: 'referred' as const,
      photoId: 'photo-1',
      referralPending: false,
      assessment: null,
      workerReply: null,
      createdAt: '2026-12-09T09:00:00.000Z',
      referredAt: '2026-12-09T10:00:00.000Z',
    };

    const makeEditService = (state: {
      exists: boolean;
      status: 'open' | 'answered' | 'cancelled' | null;
      opened: boolean;
    }) => {
      const { repo } = makeService();
      const getCaseForFarmer = jest.fn().mockResolvedValue(baseCase);
      const deleteCase = jest
        .fn()
        .mockResolvedValue({ photoPublicIds: ['adip/cases/case/photo-1'] });
      (repo as unknown as Record<string, jest.Mock>).getCaseForFarmer =
        getCaseForFarmer;
      (repo as unknown as Record<string, jest.Mock>).deleteCase = deleteCase;
      const updateCase = (repo.updateCase as jest.Mock).mockResolvedValue({
        ...baseCase,
        symptoms: 'More spots',
      });
      const cancelReferral = jest.fn().mockResolvedValue(undefined);
      const review: ReviewClient = {
        createReferral: jest.fn(),
        getReferralState: jest.fn().mockResolvedValue(state),
        cancelReferral,
      };
      const deletePhoto = jest.fn().mockResolvedValue(undefined);
      const storage: PhotoStorage = {
        upload: jest.fn(),
        download: jest.fn(),
        delete: deletePhoto,
      };
      const service = new CropService(
        repo,
        new ConfigService({}),
        undefined,
        undefined,
        review,
        undefined,
        storage,
      );
      return { service, updateCase, cancelReferral, deleteCase, deletePhoto };
    };

    it('allows editing symptoms while the referral is unopened', async () => {
      const { service, updateCase } = makeEditService({
        exists: true,
        status: 'open',
        opened: false,
      });
      const res = await service.updateCase(caseId, farmerUser, {
        symptoms: 'More spots',
      });
      expect(res.symptoms).toBe('More spots');
      expect(updateCase).toHaveBeenCalled();
    });

    it('rejects editing after a worker opened the referral', async () => {
      const { service, updateCase } = makeEditService({
        exists: true,
        status: 'open',
        opened: true,
      });
      await expect(
        service.updateCase(caseId, farmerUser, { symptoms: 'More spots' }),
      ).rejects.toThrow(ConflictError);
      expect(updateCase).not.toHaveBeenCalled();
    });

    it('deletes by cancelling the referral first, then the case and photo', async () => {
      const { service, cancelReferral, deleteCase, deletePhoto } =
        makeEditService({
          exists: true,
          status: 'open',
          opened: false,
        });
      await service.deleteCase(caseId, farmerUser);
      expect(cancelReferral).toHaveBeenCalledWith(caseId);
      expect(deleteCase).toHaveBeenCalledWith(caseId, farmerUser.id);
      expect(deletePhoto).toHaveBeenCalledWith('adip/cases/case/photo-1');
      expect(cancelReferral.mock.invocationCallOrder[0]).toBeLessThan(
        deleteCase.mock.invocationCallOrder[0],
      );
    });

    it('does not delete when expert-review reports the referral opened', async () => {
      const { service, cancelReferral, deleteCase } = makeEditService({
        exists: true,
        status: 'open',
        opened: true,
      });
      cancelReferral.mockRejectedValue(new ConflictError('opened'));
      await expect(service.deleteCase(caseId, farmerUser)).rejects.toThrow(
        ConflictError,
      );
      expect(deleteCase).not.toHaveBeenCalled();
    });
  });
});
