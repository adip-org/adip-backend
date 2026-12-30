import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { UnauthenticatedError } from '@app/common';
import { BCRYPT_ROUNDS } from '../sessions/sessions.service';
import { normalizePhone } from '../users/domain/phone';
import { UsersRepository } from '../users/users.repository';
import { OTP_TTL_SECONDS } from './afromessage-otp.provider';
import { OtpProvider } from './otp-provider';
import {
  PasswordResetRepository,
  type ResetChallenge,
} from './password-reset.repository';

export const RESET_ACCEPTED_MESSAGE =
  'If this phone number is registered, a reset code has been sent by SMS.';

/** Per-phone limits (per-IP limits are the ThrottlerGuard on the routes). */
export const RESET_COOLDOWN_SECONDS = 60;
export const RESET_MAX_REQUESTS_PER_HOUR = 5;
export const RESET_MAX_ATTEMPTS = 5;

const invalidCode = () =>
  new UnauthenticatedError(
    'INVALID_RESET_CODE',
    'That code is not valid. Request a new code and try again.',
  );

export function phoneHash(normalizedPhone: string): string {
  return createHash('sha256').update(normalizedPhone).digest('hex');
}

/**
 * Forgot/reset password by SMS one-time code (CR-010, owner: Habib).
 *
 * Enumeration safety: the request endpoint always returns the same
 * generic acceptance, for registered, unregistered, malformed,
 * rate-limited and unconfigured-provider numbers alike; a rate-limit
 * row is kept for every number. The confirm endpoint returns one
 * generic error for unknown/expired/exhausted/wrong codes.
 * Nothing here logs the phone, the code or the new password.
 */
@Injectable()
export class PasswordResetService {
  constructor(
    private readonly users: UsersRepository,
    private readonly challenges: PasswordResetRepository,
    private readonly otp: OtpProvider,
    @Inject(BCRYPT_ROUNDS) private readonly rounds: number,
  ) {}

  /** POST /auth/password-reset/request: always the same generic answer. */
  async request(phone: string, now = new Date()): Promise<{ message: string }> {
    const accepted = { message: RESET_ACCEPTED_MESSAGE };
    const normalized = normalizePhone(phone);
    if (!normalized) return accepted;

    const hash = phoneHash(normalized);
    const existing = await this.challenges.find(hash);
    const windowFresh =
      existing !== null &&
      now.getTime() - existing.windowStartedAt.getTime() < 3_600_000;
    const requestCount = windowFresh ? existing.requestCount : 0;
    const windowStartedAt = windowFresh ? existing.windowStartedAt : now;

    const coolingDown =
      existing !== null &&
      now.getTime() - existing.lastRequestedAt.getTime() <
        RESET_COOLDOWN_SECONDS * 1000;
    if (coolingDown || requestCount >= RESET_MAX_REQUESTS_PER_HOUR) {
      return accepted;
    }

    const user = await this.users.findByPhone(normalized);
    const eligible =
      user !== null && user.status === 'active' && this.otp.enabled;

    let vc: string | null = null;
    let expiresAt: Date | null = null;
    if (eligible) {
      try {
        vc = await this.otp.challenge(normalized);
        expiresAt = new Date(now.getTime() + OTP_TTL_SECONDS * 1000);
      } catch {
        // Provider failure must not reveal registration either: the caller
        // still gets the generic acceptance and can retry after cooldown.
        vc = null;
        expiresAt = null;
      }
    }

    const row: ResetChallenge = {
      phoneHash: hash,
      userId: eligible ? user.id : null,
      vc,
      expiresAt,
      attempts: 0,
      requestCount: requestCount + 1,
      windowStartedAt,
      lastRequestedAt: now,
    };
    await this.challenges.save(row);
    return accepted;
  }

  /** POST /auth/password-reset/confirm: sets the new password, or one generic error. */
  async confirm(
    phone: string,
    code: string,
    newPassword: string,
    now = new Date(),
  ): Promise<void> {
    const normalized = normalizePhone(phone);
    if (!normalized) throw invalidCode();
    const hash = phoneHash(normalized);
    const challenge = await this.challenges.find(hash);
    if (
      !challenge?.vc ||
      !challenge.userId ||
      !challenge.expiresAt ||
      challenge.expiresAt.getTime() <= now.getTime() ||
      challenge.attempts >= RESET_MAX_ATTEMPTS
    ) {
      throw invalidCode();
    }

    // Reserve the attempt atomically before asking the provider, so
    // parallel guesses cannot go past RESET_MAX_ATTEMPTS.
    if (!(await this.challenges.reserveAttempt(hash, RESET_MAX_ATTEMPTS))) {
      throw invalidCode();
    }
    let verified = false;
    try {
      verified = await this.otp.verify(normalized, code, challenge.vc);
    } catch {
      // Provider unavailable: generic answer (the attempt stays used).
      throw invalidCode();
    }
    if (!verified) throw invalidCode();

    const user = await this.users.findById(challenge.userId);
    if (
      !user ||
      user.status !== 'active' ||
      user.phoneNormalized !== normalized
    ) {
      await this.challenges.clear(hash);
      throw invalidCode();
    }
    await this.users.updatePasswordHash(
      user.id,
      await bcrypt.hash(newPassword, this.rounds),
    );
    await this.challenges.clear(hash);
  }
}
