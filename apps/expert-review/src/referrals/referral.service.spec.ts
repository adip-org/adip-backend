import { ReferralService } from './referral.service';
import { ReferralRepository } from './referral.repository';

describe('ReferralService', () => {
  const caseId = '00000000-0000-4000-8000-000000000021';
  const stored = {
    id: '00000000-0000-4000-8000-000000000031',
    caseId,
  };
  const body = {
    caseId,
    farmerId: '00000000-0000-4000-8000-000000000001',
    woredaId: '00000000-0000-4000-8000-000000000011',
    reason: 'farmer_requested',
  };

  it('returns the same referral when the same case is sent again', async () => {
    const createOrGet = jest.fn().mockResolvedValue(stored);
    const repo = { createOrGet } as unknown as ReferralRepository;
    const service = new ReferralService(repo);

    const first = await service.create(body);
    const replay = await service.create(body);

    expect(replay).toEqual(first);
    expect(replay.id).toBe(stored.id);
    expect(createOrGet).toHaveBeenNthCalledWith(1, body);
    expect(createOrGet).toHaveBeenNthCalledWith(2, body);
  });

  it('passes through referral state and cancel for CR-007', async () => {
    const state = { exists: true, status: 'open' as const, opened: false };
    const cancelled = {
      exists: true,
      status: 'cancelled' as const,
      opened: false,
    };
    const repo = {
      createOrGet: jest.fn(),
      stateForCase: jest.fn().mockResolvedValue(state),
      cancelForCase: jest.fn().mockResolvedValue(cancelled),
    } as unknown as ReferralRepository;
    const service = new ReferralService(repo);

    await expect(service.stateForCase(caseId)).resolves.toEqual(state);
    await expect(service.cancelForCase(caseId)).resolves.toEqual(cancelled);
    expect(repo.stateForCase).toHaveBeenCalledWith(caseId);
    expect(repo.cancelForCase).toHaveBeenCalledWith(caseId);
  });
});
