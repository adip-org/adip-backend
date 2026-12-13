import { generateKeyPairSync } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { UnauthenticatedError } from '@app/common';
import { UsersRepository } from '../users/users.repository';
import type { UserRecord } from '../users/domain/user';
import { SessionsService, TokenConfig } from './sessions.service';

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

const FARMER_A = '00000000-0000-4000-8000-000000000001';
const WOREDA_A = '00000000-0000-4000-8000-000000000011';
const PASSWORD = 'correct horse battery';

describe('SessionsService', () => {
  let farmer: UserRecord;
  let repo: jest.Mocked<Pick<UsersRepository, 'findByPhone' | 'findById'>>;
  let service: SessionsService;
  const jwt = new JwtService({});
  const tokens: TokenConfig = {
    privateKey,
    issuer: 'adip-auth',
    audience: 'adip-api',
    ttlSeconds: 3600,
  };

  beforeAll(() => {
    farmer = {
      id: FARMER_A,
      fullName: 'Demo Farmer A',
      phoneNormalized: '+251900000001',
      passwordHash: bcrypt.hashSync(PASSWORD, 4),
      role: 'farmer',
      status: 'active',
      woredaIds: [WOREDA_A],
    };
  });

  beforeEach(() => {
    repo = { findByPhone: jest.fn(), findById: jest.fn() };
    service = new SessionsService(
      repo as unknown as UsersRepository,
      jwt,
      tokens,
      4,
    );
  });

  describe('login', () => {
    it('returns a session with an RS256 token for valid credentials', async () => {
      repo.findByPhone.mockResolvedValue(farmer);

      const session = await service.login('0900000001', PASSWORD);

      expect(repo.findByPhone).toHaveBeenCalledWith('+251900000001');
      expect(session.expiresIn).toBe(3600);
      expect(session.user).toEqual({
        id: FARMER_A,
        role: 'farmer',
        woredaIds: [WOREDA_A],
      });
      const claims = jwt.verify<Record<string, unknown>>(session.accessToken, {
        publicKey,
        algorithms: ['RS256'],
        issuer: 'adip-auth',
        audience: 'adip-api',
      });
      expect(claims).toMatchObject({ sub: FARMER_A, role: 'farmer' });
      expect((claims.exp as number) - (claims.iat as number)).toBe(3600);
      expect(claims).not.toHaveProperty('phone');
    });

    it.each([
      ['wrong password', () => farmer, 'wrong password'],
      ['unknown phone', () => null, PASSWORD],
      [
        'suspended account',
        () => ({ ...farmer, status: 'suspended' as const }),
        PASSWORD,
      ],
      [
        'pending account with a wrong password',
        () => ({ ...farmer, status: 'pending_approval' as const }),
        'wrong password',
      ],
    ])(
      'rejects %s with the same generic error',
      async (_case, user, password) => {
        repo.findByPhone.mockResolvedValue(user());

        const attempt = service.login('0900000001', password);

        await expect(attempt).rejects.toBeInstanceOf(UnauthenticatedError);
        await expect(attempt).rejects.toMatchObject({
          code: 'INVALID_CREDENTIALS',
          message: 'Phone number or password is incorrect.',
        });
      },
    );

    it('tells a pending worker with the right password to wait for approval', async () => {
      repo.findByPhone.mockResolvedValue({
        ...farmer,
        role: 'extension_worker',
        status: 'pending_approval',
        woredaIds: [],
      });

      await expect(service.login('0900000001', PASSWORD)).rejects.toMatchObject(
        {
          statusCode: 403,
          code: 'ACCOUNT_PENDING_APPROVAL',
        },
      );
    });

    it('rejects a malformed phone without querying the database', async () => {
      await expect(
        service.login('not-a-phone', PASSWORD),
      ).rejects.toMatchObject({
        code: 'INVALID_CREDENTIALS',
      });
      expect(repo.findByPhone).not.toHaveBeenCalled();
    });
  });

  describe('currentUser', () => {
    it('returns the active user with woreda context', async () => {
      repo.findById.mockResolvedValue(farmer);
      await expect(service.currentUser(FARMER_A)).resolves.toEqual({
        id: FARMER_A,
        role: 'farmer',
        woredaIds: [WOREDA_A],
      });
    });

    it.each([
      ['missing', null],
      ['suspended', { status: 'suspended' as const }],
      ['pending', { status: 'pending_approval' as const }],
    ])('treats a %s account as signed out', async (_case, patch) => {
      repo.findById.mockResolvedValue(patch ? { ...farmer, ...patch } : null);
      await expect(service.currentUser(FARMER_A)).rejects.toBeInstanceOf(
        UnauthenticatedError,
      );
    });
  });
});
