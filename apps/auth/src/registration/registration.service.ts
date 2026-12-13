import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import * as bcrypt from 'bcryptjs';
import { ValidationError } from '@app/common';
import {
  BCRYPT_ROUNDS,
  SessionsService,
  type Session,
} from '../sessions/sessions.service';
import { normalizePhone } from '../users/domain/phone';
import type { NewUser } from '../users/domain/user';
import {
  InvalidInviteCodeError,
  UsersRepository,
} from '../users/users.repository';

export interface FarmerSignUp {
  fullName: string;
  phone: string;
  /** Must be a woreda (level 3), chosen via region › zone › woreda. */
  woredaId: string;
  password: string;
}

export interface WorkerSignUp extends FarmerSignUp {
  /** Single-use code the office issued to this staff member. */
  inviteCode: string;
}

export interface PendingApproval {
  status: 'pending_approval';
}

/**
 * Invite codes are stored as XXXX-XXXX (uppercase). People type them with
 * lowercase, spaces or no dash, so normalize first. Returns null if it can't be one.
 */
export function normalizeInviteCode(input: string): string | null {
  const raw = input.toUpperCase().replace(/[\s-]/g, '');
  return /^[A-Z0-9]{8}$/.test(raw)
    ? `${raw.slice(0, 4)}-${raw.slice(4)}`
    : null;
}

/**
 * Self-registration (A02–A05, approved change).
 * Farmers are active at once and signed in (A04). Extension workers need a valid
 * single-use invite code; they are stored as pending_approval until the office
 * approves them (A05).
 */
@Injectable()
export class RegistrationService {
  constructor(
    private readonly users: UsersRepository,
    private readonly sessions: SessionsService,
    @Inject(BCRYPT_ROUNDS) private readonly rounds: number,
  ) {}

  async registerFarmer(input: FarmerSignUp): Promise<Session> {
    const base = await this.prepare(input);
    const user: NewUser = {
      ...base,
      role: 'farmer',
      status: 'active',
      woredaId: input.woredaId,
      requestedWoredaId: null,
    };
    await this.users.create(user);

    const record = await this.users.findById(user.id);
    if (!record) throw new Error('registered user not found');
    return this.sessions.issue(record);
  }

  async registerExtensionWorker(input: WorkerSignUp): Promise<PendingApproval> {
    const code = normalizeInviteCode(input.inviteCode);
    if (!code) throw new InvalidInviteCodeError();

    const base = await this.prepare(input);
    await this.users.createWorkerWithInvite(
      {
        ...base,
        role: 'extension_worker',
        status: 'pending_approval',
        woredaId: null,
        requestedWoredaId: input.woredaId,
      },
      code,
    );
    return { status: 'pending_approval' };
  }

  /** Shared checks: phone format and a real woreda; then hash the password. */
  private async prepare(input: FarmerSignUp) {
    const phoneNormalized = normalizePhone(input.phone);
    const fieldErrors: Record<string, string[]> = {};
    if (!phoneNormalized) {
      fieldErrors.phone = ['Enter an Ethiopian mobile number.'];
    }
    if (!(await this.users.isWoreda(input.woredaId))) {
      fieldErrors.woredaId = ['Choose your woreda.'];
    }
    if (!phoneNormalized || Object.keys(fieldErrors).length) {
      throw new ValidationError(fieldErrors);
    }
    return {
      id: randomUUID(),
      fullName: input.fullName.trim(),
      phoneNormalized,
      passwordHash: await bcrypt.hash(input.password, this.rounds),
    };
  }
}
