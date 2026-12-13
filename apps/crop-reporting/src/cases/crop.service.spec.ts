import { ConfigService } from '@nestjs/config';
import { ForbiddenError, NotFoundError, ValidationError } from '@app/common';
import { CropRepository } from './crop.repository';
import { CropService, IdentityClient } from './crop.service';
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
    expect(() => validatePhotoBuffer(big)).toThrow('Photo exceeds 5 MiB limit.');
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
    const repo = {
      saveCase: jest.fn().mockResolvedValue({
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
      }),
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

    const config = new ConfigService({ PHOTO_STORAGE_DIR: './tmp-photos-test' });
    return { service: new CropService(repo, config, identity), repo };
  };

  it('rejects saving a case in an unpermitted woreda', async () => {
    const { service } = makeService();
    await expect(
      service.saveCase(caseId, farmerUser, {
        cropId: cropMaize,
        woredaId: woredaB,
        symptoms: 'Leaf spots',
      }),
    ).rejects.toThrow(ForbiddenError);
  });

  it('saves a case in a permitted woreda', async () => {
    const { service, repo } = makeService();
    const res = await service.saveCase(caseId, farmerUser, {
      cropId: cropMaize,
      woredaId: woredaA,
      symptoms: 'Leaf spots',
    });
    expect(res.id).toBe(caseId);
    expect(repo.saveCase).toHaveBeenCalledWith(
      caseId,
      farmerUser.id,
      cropMaize,
      woredaA,
      'Leaf spots',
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
