import * as bcrypt from 'bcryptjs';
import { UnauthenticatedError, ValidationError } from '@app/common';
import type { UserRecord } from '../users/domain/user';
import { PhoneTakenError, UsersRepository } from '../users/users.repository';
import { ProfileService } from './profile.service';

const FARMER_A = '00000000-0000-4000-8000-000000000001';
const EXPERT_A = '00000000-0000-4000-8000-000000000003';
const WOREDA_A = '00000000-0000-4000-8000-000000000011';
const WOREDA_B = '00000000-0000-4000-8000-000000000012';

const fieldErrorsOf = async (p: Promise<unknown>) => {
  const err = await p.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ValidationError);
  return (err as ValidationError).fieldErrors;
};

describe('ProfileService', () => {
  const currentPassword = 'current-password';
  let hash: string;
  let users: Record<string, UserRecord>;
  let repo: jest.Mocked<
    Pick<
      UsersRepository,
      | 'findById'
      | 'isWoreda'
      | 'woredaNames'
      | 'updateProfile'
      | 'updatePasswordHash'
      | 'findCreatedAt'
    >
  >;
  let service: ProfileService;

  beforeAll(async () => {
    hash = await bcrypt.hash(currentPassword, 4);
  });

  beforeEach(() => {
    users = {
      [FARMER_A]: {
        id: FARMER_A,
        fullName: 'Demo Farmer A',
        phoneNormalized: '+251900000001',
        passwordHash: hash,
        role: 'farmer',
        status: 'active',
        woredaIds: [WOREDA_A],
        staffId: null,
      },
      [EXPERT_A]: {
        id: EXPERT_A,
        fullName: 'Demo Expert A',
        phoneNormalized: '+251900000003',
        passwordHash: hash,
        role: 'extension_worker',
        status: 'active',
        woredaIds: [WOREDA_A],
        staffId: 'EW-DEMO-0003',
      },
    };
    repo = {
      findById: jest.fn((id: string) => Promise.resolve(users[id] ?? null)),
      isWoreda: jest.fn((id: string) =>
        Promise.resolve([WOREDA_A, WOREDA_B].includes(id)),
      ),
      woredaNames: jest.fn((ids: readonly string[]) =>
        Promise.resolve(
          ids.map((id) => ({
            id,
            name: id === WOREDA_A ? "Ada'a" : 'Dugda',
            zone: 'East Shewa',
            region: 'Oromia',
          })),
        ),
      ),
      updateProfile: jest.fn((id, changes) => {
        const u = users[id];
        users[id] = {
          ...u,
          fullName: changes.fullName ?? u.fullName,
          phoneNormalized: changes.phoneNormalized ?? u.phoneNormalized,
          woredaIds: changes.woredaId ? [changes.woredaId] : u.woredaIds,
        };
        return Promise.resolve();
      }),
      updatePasswordHash: jest.fn().mockResolvedValue(undefined),
      findCreatedAt: jest.fn().mockResolvedValue('2026-12-13T00:00:00.000Z'),
    };
    service = new ProfileService(repo as unknown as UsersRepository, 4);
  });

  describe('getProfile', () => {
    it('returns the farmer profile with woreda names and no staff ID', async () => {
      await expect(service.getProfile(FARMER_A)).resolves.toEqual({
        id: FARMER_A,
        role: 'farmer',
        fullName: 'Demo Farmer A',
        phone: '+251900000001',
        staffId: null,
        woredas: [
          { id: WOREDA_A, name: "Ada'a", zone: 'East Shewa', region: 'Oromia' },
        ],
      });
    });

    it('returns the worker staff ID set by the office', async () => {
      const profile = await service.getProfile(EXPERT_A);
      expect(profile.staffId).toBe('EW-DEMO-0003');
      expect(profile.role).toBe('extension_worker');
    });

    it.each(['pending_approval', 'suspended'] as const)(
      'treats a %s account as signed out',
      async (status) => {
        users[FARMER_A].status = status;
        await expect(service.getProfile(FARMER_A)).rejects.toBeInstanceOf(
          UnauthenticatedError,
        );
      },
    );

    it('treats an unknown user as signed out', async () => {
      await expect(
        service.getProfile('00000000-0000-4000-8000-000000000099'),
      ).rejects.toBeInstanceOf(UnauthenticatedError);
    });
  });

  describe('updateProfile', () => {
    it('trims the name, normalizes the phone and moves the farmer woreda', async () => {
      const profile = await service.updateProfile(FARMER_A, {
        fullName: '  Almaz Bekele ',
        phone: '0911 22 33 44',
        woredaId: WOREDA_B,
      });
      expect(repo.updateProfile).toHaveBeenCalledWith(FARMER_A, {
        fullName: 'Almaz Bekele',
        phoneNormalized: '+251911223344',
        woredaId: WOREDA_B,
      });
      expect(profile).toMatchObject({
        fullName: 'Almaz Bekele',
        phone: '+251911223344',
        woredas: [
          { id: WOREDA_B, name: 'Dugda', zone: 'East Shewa', region: 'Oromia' },
        ],
      });
    });

    it('changes nothing when the body is empty', async () => {
      await service.updateProfile(FARMER_A, {});
      expect(repo.updateProfile).not.toHaveBeenCalled();
    });

    it('rejects a bad phone and a non-woreda area together, saving nothing', async () => {
      const errors = await fieldErrorsOf(
        service.updateProfile(FARMER_A, {
          phone: '12345',
          woredaId: '267e9320-3530-47db-a701-c29a1ce0e0da',
        }),
      );
      expect(Object.keys(errors ?? {}).sort()).toEqual(['phone', 'woredaId']);
      expect(repo.updateProfile).not.toHaveBeenCalled();
    });

    it('does not let an extension worker change their woreda', async () => {
      const errors = await fieldErrorsOf(
        service.updateProfile(EXPERT_A, { woredaId: WOREDA_B }),
      );
      expect(errors).toEqual({
        woredaId: ['Ask your office to change your woreda.'],
      });
      expect(repo.updateProfile).not.toHaveBeenCalled();
    });

    it('lets an extension worker change name and phone', async () => {
      const profile = await service.updateProfile(EXPERT_A, {
        fullName: 'Worku T.',
        phone: '+251 700 000 003',
      });
      expect(profile).toMatchObject({
        fullName: 'Worku T.',
        phone: '+251700000003',
        staffId: 'EW-DEMO-0003',
      });
    });

    it('passes the duplicate-phone conflict through', async () => {
      repo.updateProfile.mockRejectedValueOnce(new PhoneTakenError());
      await expect(
        service.updateProfile(FARMER_A, { phone: '0900000002' }),
      ).rejects.toBeInstanceOf(PhoneTakenError);
    });
  });

  describe('changePassword', () => {
    it('stores a new bcrypt hash when the current password matches', async () => {
      await service.changePassword(FARMER_A, {
        currentPassword,
        newPassword: 'a-brand-new-password',
      });
      const [id, newHash] = repo.updatePasswordHash.mock.calls[0];
      expect(id).toBe(FARMER_A);
      await expect(
        bcrypt.compare('a-brand-new-password', newHash),
      ).resolves.toBe(true);
    });

    it('rejects a wrong current password as a field error, not a 401', async () => {
      const errors = await fieldErrorsOf(
        service.changePassword(FARMER_A, {
          currentPassword: 'wrong-password',
          newPassword: 'a-brand-new-password',
        }),
      );
      expect(errors).toEqual({
        currentPassword: ['Your current password is incorrect.'],
      });
      expect(repo.updatePasswordHash).not.toHaveBeenCalled();
    });

    it('rejects reusing the current password', async () => {
      const errors = await fieldErrorsOf(
        service.changePassword(FARMER_A, {
          currentPassword,
          newPassword: currentPassword,
        }),
      );
      expect(Object.keys(errors ?? {})).toEqual(['newPassword']);
    });
  });
  describe('exportAccount (CR-015)', () => {
    it('exports the signed-in farmer account, with no password hash', async () => {
      const data = await service.exportAccount(FARMER_A);
      expect(data.account).toMatchObject({
        id: FARMER_A,
        role: 'farmer',
        status: 'active',
        fullName: 'Demo Farmer A',
        phone: '+251900000001',
        staffId: null,
        createdAt: '2026-12-13T00:00:00.000Z',
      });
      expect(data.account.woredas).toHaveLength(1);
      expect(Date.parse(data.exportedAt)).not.toBeNaN();
      expect(JSON.stringify(data)).not.toContain(hash);
      expect(JSON.stringify(data)).not.toContain('passwordHash');
    });

    it('exports a worker with staff ID and assigned woredas', async () => {
      const data = await service.exportAccount(EXPERT_A);
      expect(data.account).toMatchObject({
        role: 'extension_worker',
        staffId: 'EW-DEMO-0003',
      });
    });

    it('refuses an unknown or inactive account', async () => {
      await expect(
        service.exportAccount('00000000-0000-4000-8000-000000000099'),
      ).rejects.toBeInstanceOf(UnauthenticatedError);
      users[FARMER_A] = { ...users[FARMER_A], status: 'suspended' };
      await expect(service.exportAccount(FARMER_A)).rejects.toBeInstanceOf(
        UnauthenticatedError,
      );
    });
  });
});
