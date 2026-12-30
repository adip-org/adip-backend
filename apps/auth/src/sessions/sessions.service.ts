import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import {
  ForbiddenError,
  JWT_ALGORITHM,
  UnauthenticatedError,
} from '@app/common';
import { normalizePhone } from '../users/domain/phone';
import {
  toUserView,
  type UserRecord,
  type UserView,
} from '../users/domain/user';
import { UsersRepository } from '../users/users.repository';

export const TOKEN_CONFIG = Symbol('TOKEN_CONFIG');
export const BCRYPT_ROUNDS = Symbol('BCRYPT_ROUNDS');

export interface TokenConfig {
  privateKey: string;
  issuer: string;
  audience: string;
  ttlSeconds: number;
}

export interface Session {
  accessToken: string;
  expiresIn: number;
  user: UserView;
}

const invalidCredentials = () =>
  new UnauthenticatedError(
    'INVALID_CREDENTIALS',
    'Phone number or password is incorrect.',
  );

@Injectable()
export class SessionsService {
  /** Compared against when the user does not exist, so timing does not reveal it. */
  private readonly dummyHash: string;

  constructor(
    private readonly users: UsersRepository,
    private readonly jwt: JwtService,
    @Inject(TOKEN_CONFIG) private readonly tokens: TokenConfig,
    @Inject(BCRYPT_ROUNDS) rounds: number,
  ) {
    this.dummyHash = bcrypt.hashSync('not-a-real-password', rounds);
  }

  async login(phone: string, password: string): Promise<Session> {
    const normalized = normalizePhone(phone);
    if (!normalized) {
      await bcrypt.compare(password, this.dummyHash);
      throw invalidCredentials();
    }

    const user = await this.users.findByPhone(normalized);
    const ok = await bcrypt.compare(
      password,
      user?.passwordHash ?? this.dummyHash,
    );
    if (
      !user ||
      !ok ||
      user.status === 'suspended' ||
      user.status === 'rejected'
    ) {
      throw invalidCredentials();
    }
    // Only someone who knows the password learns the account is pending.
    if (user.status === 'pending_approval') {
      throw new ForbiddenError(
        'Your account is waiting for approval.',
        'ACCOUNT_PENDING_APPROVAL',
      );
    }
    return this.issue(user);
  }

  /** Signs an access token for an active user (login and farmer sign-up). */
  async issue(user: UserRecord): Promise<Session> {
    const accessToken = await this.jwt.signAsync(
      { role: user.role },
      {
        privateKey: this.tokens.privateKey,
        algorithm: JWT_ALGORITHM,
        subject: user.id,
        issuer: this.tokens.issuer,
        audience: this.tokens.audience,
        expiresIn: this.tokens.ttlSeconds,
      },
    );
    return {
      accessToken,
      expiresIn: this.tokens.ttlSeconds,
      user: toUserView(user),
    };
  }

  /** GET /me: the token is valid, but the account must still exist and be active. */
  async currentUser(userId: string): Promise<UserView> {
    const user = await this.users.findById(userId);
    if (!user || user.status !== 'active') throw new UnauthenticatedError();
    return toUserView(user);
  }
}
