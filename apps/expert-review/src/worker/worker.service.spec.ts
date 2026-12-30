import { ConflictError, NotFoundError } from '@app/common';
import {
  decideReply,
  replyRequestHash,
  validateCorrection,
  WorkerService,
} from './worker.service';
import type { ReplyDto } from './dto/worker.dto';

const workerId = '00000000-0000-4000-8000-000000000003';
const otherWoreda = '00000000-0000-4000-8000-000000000012';
const woredaA = '00000000-0000-4000-8000-000000000011';
const referralId = '00000000-0000-4000-8000-000000000041';
const caseId = '00000000-0000-4000-8000-000000000021';

const storedReply: ReplyDto = {
  id: '00000000-0000-4000-8000-000000000051',
  action: 'advise',
  message: 'Check the lower leaves.',
  createdAt: '2026-12-13T12:00:00.000Z',
  caseId,
  correctionVerdict: null,
  correctedLabel: null,
};

describe('decideReply', () => {
  it('stores the first reply', () => {
    expect(
      decideReply({ hasReply: false, stored: null, requestHash: 'h1' }),
    ).toEqual({ kind: 'store' });
  });

  it('returns the stored reply for the same key and body', () => {
    expect(
      decideReply({
        hasReply: true,
        stored: { hash: 'h1', response: storedReply },
        requestHash: 'h1',
      }),
    ).toEqual({ kind: 'replay', reply: storedReply });
  });

  it('conflicts when the same key is reused with a different body', () => {
    expect(
      decideReply({
        hasReply: true,
        stored: { hash: 'h1', response: storedReply },
        requestHash: 'h2',
      }),
    ).toEqual({ kind: 'conflict' });
  });

  it('conflicts when a second reply uses a new key', () => {
    expect(
      decideReply({ hasReply: true, stored: null, requestHash: 'h2' }),
    ).toEqual({ kind: 'conflict' });
  });
});

describe('WorkerService', () => {
  const cropCase = {
    id: caseId,
    cropName: 'Maize',
    symptoms: 'Leaf spots',
    status: 'referred' as const,
    photoId: null,
    referralPending: false,
    assessment: null,
    workerReply: null,
    createdAt: '2026-12-13T08:00:00.000Z',
    referredAt: '2026-12-13T09:00:00.000Z',
  };

  function makeService(woredaId: string) {
    const repo = {
      list: jest.fn(),
      getById: jest.fn().mockResolvedValue({
        id: referralId,
        caseId,
        farmerId: '00000000-0000-4000-8000-000000000001',
        woredaId,
        reason: 'farmer_requested',
        status: 'open',
        createdAt: new Date('2026-12-13T09:00:00.000Z'),
        reply: null,
      }),
      getMutation: jest.fn().mockResolvedValue(null),
      markOpened: jest.fn().mockResolvedValue(undefined),
      getReplyById: jest.fn(),
      commitReply: jest.fn().mockResolvedValue(storedReply),
    };
    const identity = {
      getUser: jest.fn().mockResolvedValue({
        id: workerId,
        role: 'extension_worker' as const,
        woredaIds: [woredaA],
      }),
    };
    const crop = {
      getCase: jest.fn().mockResolvedValue(cropCase),
      getPhoto: jest.fn().mockResolvedValue(undefined),
    };
    const dispatcher = {
      deliverReply: jest.fn().mockResolvedValue(undefined),
    };
    const service = new WorkerService(
      repo as never,
      identity,
      crop,
      dispatcher as never,
    );
    return { service, repo, crop, dispatcher };
  }

  it('keeps accessible cases when a queue entry has no visible crop case', async () => {
    const { service, repo, crop } = makeService(woredaA);
    const row = {
      id: referralId,
      caseId,
      woredaId: woredaA,
      reason: 'farmer_requested',
      createdAt: new Date(),
      reply: null,
    };
    repo.list.mockResolvedValue({ rows: [row, row], nextCursor: 'next' });
    crop.getCase.mockRejectedValueOnce(new NotFoundError());
    const page = await service.list(
      { id: workerId, role: 'extension_worker' },
      {},
    );
    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).toBe('next');
  });

  it('hides a referral outside the worker’s current woredas', async () => {
    const { service, crop } = makeService(otherWoreda);
    await expect(
      service.getOne({ id: workerId, role: 'extension_worker' }, referralId),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(crop.getCase).not.toHaveBeenCalled();
  });

  it('stamps the referral opened when a worker opens the detail (CR-007)', async () => {
    const { service, repo } = makeService(woredaA);
    const dto = await service.getOne(
      { id: workerId, role: 'extension_worker' },
      referralId,
    );
    expect(dto.id).toBe(referralId);
    expect(repo.markOpened).toHaveBeenCalledWith(referralId, workerId);
  });

  it('does not stamp a referral outside the worker woredas (CR-007)', async () => {
    const { service, repo } = makeService(otherWoreda);
    await expect(
      service.getOne({ id: workerId, role: 'extension_worker' }, referralId),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(repo.markOpened).not.toHaveBeenCalled();
  });

  it('returns a stored reply for the internal lookup', async () => {
    const { service, repo } = makeService(woredaA);
    repo.getReplyById = jest.fn().mockResolvedValue(storedReply);
    await expect(service.getInternalReply(storedReply.id)).resolves.toEqual(
      storedReply,
    );
    expect(repo.getReplyById).toHaveBeenCalledWith(storedReply.id);
  });

  it('hides an unknown reply from the internal lookup', async () => {
    const { service, repo } = makeService(woredaA);
    repo.getReplyById = jest.fn().mockResolvedValue(null);
    await expect(
      service.getInternalReply(storedReply.id),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('delivers the outbox after a reply is stored', async () => {
    const { service, dispatcher } = makeService(woredaA);
    await expect(
      service.reply(
        { id: workerId, role: 'extension_worker' },
        referralId,
        'key-1',
        { action: 'advise', message: 'Check the lower leaves.' },
      ),
    ).resolves.toEqual(storedReply);
    expect(dispatcher.deliverReply).toHaveBeenCalledWith(storedReply.id);
  });

  it('returns the saved reply when outbox delivery fails', async () => {
    const { service, dispatcher } = makeService(woredaA);
    dispatcher.deliverReply.mockRejectedValue(new Error('crop down'));
    await expect(
      service.reply(
        { id: workerId, role: 'extension_worker' },
        referralId,
        'key-1',
        { action: 'advise', message: 'Check the lower leaves.' },
      ),
    ).resolves.toEqual(storedReply);
  });

  it('retries delivery when the same reply is replayed', async () => {
    const { service, repo, dispatcher } = makeService(woredaA);
    repo.getById.mockResolvedValue({
      id: referralId,
      caseId,
      farmerId: '00000000-0000-4000-8000-000000000001',
      woredaId: woredaA,
      reason: 'farmer_requested',
      status: 'answered',
      createdAt: new Date('2026-12-13T09:00:00.000Z'),
      reply: storedReply,
    });
    repo.getMutation.mockResolvedValue({
      hash: replyRequestHash({
        action: 'advise',
        message: 'Check the lower leaves.',
      }),
      response: storedReply,
    });
    await expect(
      service.reply(
        { id: workerId, role: 'extension_worker' },
        referralId,
        'key-1',
        { action: 'advise', message: 'Check the lower leaves.' },
      ),
    ).resolves.toEqual(storedReply);
    expect(repo.commitReply).not.toHaveBeenCalled();
    expect(dispatcher.deliverReply).toHaveBeenCalledWith(storedReply.id);
  });

  it('rejects a second reply', async () => {
    const { service, repo } = makeService(woredaA);
    repo.getById.mockResolvedValue({
      id: referralId,
      caseId,
      farmerId: '00000000-0000-4000-8000-000000000001',
      woredaId: woredaA,
      reason: 'farmer_requested',
      status: 'answered',
      createdAt: new Date('2026-12-13T09:00:00.000Z'),
      reply: storedReply,
    });
    await expect(
      service.reply(
        { id: workerId, role: 'extension_worker' },
        referralId,
        'key-2',
        { action: 'advise', message: 'Another note.' },
      ),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(repo.commitReply).not.toHaveBeenCalled();
  });

  it('accepts a new reply on a referral reopened after a clearer photo', async () => {
    const { service, repo, dispatcher } = makeService(woredaA);
    repo.getById.mockResolvedValue({
      id: referralId,
      caseId,
      farmerId: '00000000-0000-4000-8000-000000000001',
      woredaId: woredaA,
      reason: 'clearer_photo_submitted',
      status: 'open',
      createdAt: new Date('2026-12-13T09:00:00.000Z'),
      reply: { ...storedReply, action: 'request_clearer_photo' },
    });
    await expect(
      service.reply(
        { id: workerId, role: 'extension_worker' },
        referralId,
        'key-3',
        { action: 'advise', message: 'Clear now. Check the lower leaves.' },
      ),
    ).resolves.toEqual(storedReply);
    expect(repo.commitReply).toHaveBeenCalledTimes(1);
    expect(dispatcher.deliverReply).toHaveBeenCalledWith(storedReply.id);
  });
});

describe('validateCorrection (CR-009)', () => {
  const base = { action: 'advise' as const, message: 'Advice.' };

  it('allows a reply with no correction', () => {
    expect(() => validateCorrection({ ...base })).not.toThrow();
  });

  it('allows correct with an internal note and no label', () => {
    expect(() =>
      validateCorrection({
        ...base,
        correctionVerdict: 'correct',
        correctionNote: 'Matches the photo.',
      }),
    ).not.toThrow();
  });

  it('allows incorrect with a corrected label', () => {
    expect(() =>
      validateCorrection({
        ...base,
        correctionVerdict: 'incorrect',
        correctedLabel: 'Maize streak virus',
      }),
    ).not.toThrow();
  });

  it('rejects partly_correct without a corrected label', () => {
    expect(() =>
      validateCorrection({ ...base, correctionVerdict: 'partly_correct' }),
    ).toThrow();
  });

  it('rejects a corrected label when the AI was marked correct', () => {
    expect(() =>
      validateCorrection({
        ...base,
        correctionVerdict: 'correct',
        correctedLabel: 'Something else',
      }),
    ).toThrow();
  });

  it('rejects a label or note without a verdict', () => {
    expect(() =>
      validateCorrection({ ...base, correctedLabel: 'Something else' }),
    ).toThrow();
    expect(() =>
      validateCorrection({ ...base, correctionNote: 'Internal.' }),
    ).toThrow();
  });

  it('hashes the correction, so a reused key with a different correction conflicts', () => {
    const a = replyRequestHash({
      ...base,
      correctionVerdict: 'incorrect',
      correctedLabel: 'Maize streak virus',
    });
    const b = replyRequestHash({
      ...base,
      correctionVerdict: 'incorrect',
      correctedLabel: 'Northern leaf blight',
    });
    const plain = replyRequestHash({ ...base });
    expect(a).not.toEqual(b);
    expect(a).not.toEqual(plain);
  });
});
