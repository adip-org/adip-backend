import * as bcrypt from 'bcryptjs';
import { ValidationError } from '@app/common';
import type { NewUser, UserRecord } from '../users/domain/user';
import {
  InvalidInviteCodeError,
  PhoneTakenError,
  UsersRepository,
} from '../users/users.repository';
import { SessionsService, type Session } from '../sessions/sessions.service';
import {
  RegistrationService,
  normalizeInviteCode,
} from './registration.service';

const WOREDA_A = '00000000-0000-4000-8000-000000000011';
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('normalizeInviteCode', () => {
  it.each([
    ['k7qm-3xpa', 'K7QM-3XPA'],
    [' K7QM 3XPA ', 'K7QM-3XPA'],
    ['k7qm3xpa', 'K7QM-3XPA'],
  ])('normalizes %p to %p', (input, expected) => {
    expect(normalizeInviteCode(input)).toBe(expected);
  });

  it.each(['', 'K7QM', 'K7QM-3XPA-ZZ', 'K7Q!-3XPA'])('rejects %p', (input) => {
    expect(normalizeInviteCode(input)).toBeNull();
  });
});

describe('RegistrationService', () => {
  let repo: jest.Mocked<
    Pick<
      UsersRepository,
      'isWoreda' | 'create' | 'createWorkerWithInvite' | 'findById'
    >
  >;
  let sessions: jest.Mocked<Pick<SessionsService, 'issue'>>;
  let service: RegistrationService;
  let created: NewUser | undefined;
  let redeemed: string | undefined;

  const session: Session = {
    accessToken: 'jwt',
    expiresIn: 3600,
    user: { id: 'x', role: 'farmer', woredaIds: [WOREDA_A] },
  };

  beforeEach(() => {
    created = undefined;
    redeemed = undefined;
    repo = {
      isWoreda: jest.fn().mockResolvedValue(true),
      create: jest.fn((user: NewUser) => {
        created = user;
        return Promise.resolve();
      }),
      createWorkerWithInvite: jest.fn((user: NewUser, code: string) => {
        created = user;
        redeemed = code;
        return Promise.resolve();
      }),
      findById: jest.fn((id: string): Promise<UserRecord | null> =>
        Promise.resolve(
          created && {
            id,
            fullName: created.fullName,
            phoneNormalized: created.phoneNormalized,
            passwordHash: created.passwordHash,
            role: created.role,
            status: created.status,
            woredaIds: created.woredaId ? [created.woredaId] : [],
            staffId: null,
          },
        ),
      ),
    };
    sessions = { issue: jest.fn().mockResolvedValue(session) };
    service = new RegistrationService(
      repo as unknown as UsersRepository,
      sessions as unknown as SessionsService,
      4,
    );
  });

  describe('registerFarmer', () => {
    const input = {
      fullName: '  Almaz Bekele ',
      phone: '0911 22 33 44',
      woredaId: WOREDA_A,
      password: 'strong-pass-1',
    };

    it('creates an active farmer and signs them in', async () => {
      const result = await service.registerFarmer(input);

      expect(result).toBe(session);
      expect(created).toMatchObject({
        fullName: 'Almaz Bekele',
        phoneNormalized: '+251911223344',
        role: 'farmer',
        status: 'active',
        woredaId: WOREDA_A,
        requestedWoredaId: null,
      });
      expect(created?.id).toMatch(UUID_V4);
      expect(bcrypt.compareSync('strong-pass-1', created!.passwordHash)).toBe(
        true,
      );
      expect(sessions.issue).toHaveBeenCalledWith(
        expect.objectContaining({ id: created?.id, status: 'active' }),
      );
    });

    it('rejects an invalid phone as a field error', async () => {
      await expect(
        service.registerFarmer({ ...input, phone: '12345' }),
      ).rejects.toMatchObject({
        constructor: ValidationError,
        fieldErrors: { phone: ['Enter an Ethiopian mobile number.'] },
      });
      expect(repo.create).not.toHaveBeenCalled();
    });

    it('rejects an area that is not a woreda (e.g. a zone) as a field error', async () => {
      repo.isWoreda.mockResolvedValue(false);
      await expect(service.registerFarmer(input)).rejects.toMatchObject({
        fieldErrors: { woredaId: ['Choose your woreda.'] },
      });
    });

    it('passes a duplicate phone through as 409 PHONE_TAKEN', async () => {
      repo.create.mockRejectedValue(new PhoneTakenError());
      await expect(service.registerFarmer(input)).rejects.toMatchObject({
        statusCode: 409,
        code: 'PHONE_TAKEN',
      });
      expect(sessions.issue).not.toHaveBeenCalled();
    });
  });

  describe('registerExtensionWorker', () => {
    const input = {
      fullName: 'Kebede Alemu',
      phone: '+251 922 334 455',
      woredaId: WOREDA_A,
      inviteCode: ' k7qm 3xpa ',
      password: 'strong-pass-2',
    };

    it('creates a pending worker, redeems the normalized code, does not sign in', async () => {
      const result = await service.registerExtensionWorker(input);

      expect(result).toEqual({ status: 'pending_approval' });
      expect(redeemed).toBe('K7QM-3XPA');
      expect(created).toMatchObject({
        phoneNormalized: '+251922334455',
        role: 'extension_worker',
        status: 'pending_approval',
        woredaId: null,
        requestedWoredaId: WOREDA_A,
      });
      expect(sessions.issue).not.toHaveBeenCalled();
    });

    it('rejects a malformed code before touching the database', async () => {
      await expect(
        service.registerExtensionWorker({ ...input, inviteCode: 'nope' }),
      ).rejects.toMatchObject({
        fieldErrors: { inviteCode: ['This invite code is not valid.'] },
      });
      expect(repo.createWorkerWithInvite).not.toHaveBeenCalled();
    });

    it('an unknown, used or wrong-woreda code is a field error on inviteCode', async () => {
      repo.createWorkerWithInvite.mockRejectedValue(
        new InvalidInviteCodeError(),
      );
      await expect(
        service.registerExtensionWorker(input),
      ).rejects.toMatchObject({
        statusCode: 400,
        fieldErrors: { inviteCode: ['This invite code is not valid.'] },
      });
    });
  });
});
