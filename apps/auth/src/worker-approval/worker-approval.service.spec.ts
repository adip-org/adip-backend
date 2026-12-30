import { ConflictError, NotFoundError, ValidationError } from '@app/common';
import type { UsersRepository } from '../users/users.repository';
import { WorkerApprovalService } from './worker-approval.service';

const WORKER = '00000000-0000-4000-8000-000000000021';
const WOREDA_A = '00000000-0000-4000-8000-000000000011';
const WOREDA_B = '00000000-0000-4000-8000-000000000012';

describe('WorkerApprovalService (CR-011)', () => {
  let repo: jest.Mocked<
    Pick<
      UsersRepository,
      | 'listPendingWorkers'
      | 'woredaNames'
      | 'isWoreda'
      | 'approveWorker'
      | 'rejectWorker'
    >
  >;
  let service: WorkerApprovalService;

  beforeEach(() => {
    repo = {
      listPendingWorkers: jest.fn().mockResolvedValue([
        {
          id: WORKER,
          fullName: 'Test Worker',
          phone: '+251911223344',
          requestedWoredaId: WOREDA_A,
          createdAt: '2026-12-29T00:00:00.000Z',
        },
      ]),
      woredaNames: jest
        .fn()
        .mockResolvedValue([
          { id: WOREDA_A, name: "Ada'a", zone: 'East Shewa', region: 'Oromia' },
        ]),
      isWoreda: jest.fn().mockResolvedValue(true),
      approveWorker: jest
        .fn()
        .mockResolvedValue({ kind: 'approved', woredaIds: [WOREDA_A] }),
      rejectWorker: jest.fn().mockResolvedValue('rejected'),
    };
    service = new WorkerApprovalService(repo as unknown as UsersRepository);
  });

  it('lists pending workers with the requested woreda named', async () => {
    const { items } = await service.listPending();
    expect(items).toHaveLength(1);
    expect(items[0].requestedWoreda?.name).toBe("Ada'a");
    expect(items[0].phone).toBe('+251911223344');
  });

  it('approves with no woredaIds: repository defaults to the requested woreda', async () => {
    await expect(service.approve(WORKER, {})).resolves.toEqual({
      id: WORKER,
      status: 'active',
      woredaIds: [WOREDA_A],
    });
    expect(repo.approveWorker).toHaveBeenCalledWith(WORKER, null, null);
  });

  it('dedupes woredaIds and trims the staff ID', async () => {
    repo.approveWorker.mockResolvedValue({
      kind: 'approved',
      woredaIds: [WOREDA_A, WOREDA_B],
    });
    await service.approve(WORKER, {
      woredaIds: [WOREDA_A, WOREDA_A, WOREDA_B],
      staffId: '  ST-1 ',
    });
    expect(repo.approveWorker).toHaveBeenCalledWith(
      WORKER,
      [WOREDA_A, WOREDA_B],
      'ST-1',
    );
  });

  it('rejects a non-woreda assignment before touching the worker', async () => {
    repo.isWoreda.mockResolvedValue(false);
    await expect(
      service.approve(WORKER, { woredaIds: [WOREDA_B] }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(repo.approveWorker).not.toHaveBeenCalled();
  });

  it('maps not_found to 404 and not_pending to 409 on approve', async () => {
    repo.approveWorker.mockResolvedValue({ kind: 'not_found' });
    await expect(service.approve(WORKER, {})).rejects.toBeInstanceOf(
      NotFoundError,
    );
    repo.approveWorker.mockResolvedValue({ kind: 'not_pending' });
    await expect(service.approve(WORKER, {})).rejects.toBeInstanceOf(
      ConflictError,
    );
  });

  it('a repeated approval returns the current assignments', async () => {
    repo.approveWorker.mockResolvedValue({
      kind: 'already_active',
      woredaIds: [WOREDA_B],
    });
    await expect(service.approve(WORKER, {})).resolves.toEqual({
      id: WORKER,
      status: 'active',
      woredaIds: [WOREDA_B],
    });
  });

  it('rejects, and a repeated rejection is still a success', async () => {
    await expect(service.reject(WORKER)).resolves.toEqual({
      id: WORKER,
      status: 'rejected',
    });
    repo.rejectWorker.mockResolvedValue('already_rejected');
    await expect(service.reject(WORKER)).resolves.toEqual({
      id: WORKER,
      status: 'rejected',
    });
  });

  it('maps not_found to 404 and not_pending to 409 on reject', async () => {
    repo.rejectWorker.mockResolvedValue('not_found');
    await expect(service.reject(WORKER)).rejects.toBeInstanceOf(NotFoundError);
    repo.rejectWorker.mockResolvedValue('not_pending');
    await expect(service.reject(WORKER)).rejects.toBeInstanceOf(ConflictError);
  });
});
