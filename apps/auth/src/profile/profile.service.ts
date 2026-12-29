import { Inject, Injectable } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { UnauthenticatedError, ValidationError } from '@app/common';
import { BCRYPT_ROUNDS } from '../sessions/sessions.service';
import { normalizePhone } from '../users/domain/phone';
import type {
  AccountExportView,
  ProfileChanges,
  ProfileView,
  UserRecord,
} from '../users/domain/user';
import { UsersRepository } from '../users/users.repository';

export interface ProfileUpdate {
  fullName?: string;
  phone?: string;
  woredaId?: string;
}

export interface PasswordChange {
  currentPassword: string;
  newPassword: string;
}

/**
 * The signed-in user's own account (F06–F08 farmer, E05–E07 extension worker).
 * The user id always comes from the verified token, never from the body.
 */
@Injectable()
export class ProfileService {
  constructor(
    private readonly users: UsersRepository,
    @Inject(BCRYPT_ROUNDS) private readonly rounds: number,
  ) {}

  /** GET /me/profile. */
  async getProfile(userId: string): Promise<ProfileView> {
    return this.toView(await this.activeUser(userId));
  }

  /**
   * PATCH /me/profile. Farmers may change name, phone and woreda.
   * Extension workers may change name and phone; their woreda and staff ID are
   * set by their office.
   */
  async updateProfile(
    userId: string,
    input: ProfileUpdate,
  ): Promise<ProfileView> {
    const user = await this.activeUser(userId);
    const fieldErrors: Record<string, string[]> = {};
    const changes: ProfileChanges = {};

    if (input.fullName !== undefined) changes.fullName = input.fullName.trim();

    if (input.phone !== undefined) {
      const normalized = normalizePhone(input.phone);
      if (normalized) changes.phoneNormalized = normalized;
      else fieldErrors.phone = ['Enter an Ethiopian mobile number.'];
    }

    if (input.woredaId !== undefined) {
      if (user.role !== 'farmer') {
        fieldErrors.woredaId = ['Ask your office to change your woreda.'];
      } else if (!(await this.users.isWoreda(input.woredaId))) {
        fieldErrors.woredaId = ['Choose your woreda.'];
      } else {
        changes.woredaId = input.woredaId;
      }
    }

    if (Object.keys(fieldErrors).length) throw new ValidationError(fieldErrors);
    if (Object.keys(changes).length) {
      await this.users.updateProfile(user.id, changes);
    }
    return this.getProfile(user.id);
  }

  /**
   * GET /me/export (CR-015): everything auth holds about the signed-in
   * user, as one JSON document. Other services' data (cases, photos,
   * referrals, notifications) is not included yet; the design for a
   * full export and for account deletion is in
   * docs/features/account-deletion-export.md.
   */
  async exportAccount(userId: string): Promise<AccountExportView> {
    const user = await this.activeUser(userId);
    const createdAt = await this.users.findCreatedAt(user.id);
    if (!createdAt) throw new UnauthenticatedError();
    return {
      exportedAt: new Date().toISOString(),
      account: {
        ...(await this.toView(user)),
        status: user.status,
        createdAt,
      },
    };
  }

  /** POST /me/password: needs the current password; 204 on success. */
  async changePassword(userId: string, input: PasswordChange): Promise<void> {
    const user = await this.activeUser(userId);
    const ok = await bcrypt.compare(input.currentPassword, user.passwordHash);
    // 400, not 401: a wrong current password must not end the session.
    if (!ok) {
      throw new ValidationError({
        currentPassword: ['Your current password is incorrect.'],
      });
    }
    if (input.newPassword === input.currentPassword) {
      throw new ValidationError({
        newPassword: ['Choose a password you have not used here.'],
      });
    }
    await this.users.updatePasswordHash(
      user.id,
      await bcrypt.hash(input.newPassword, this.rounds),
    );
  }

  /** Same rule as GET /me: the account must still exist and be active. */
  private async activeUser(userId: string): Promise<UserRecord> {
    const user = await this.users.findById(userId);
    if (!user || user.status !== 'active') throw new UnauthenticatedError();
    return user;
  }

  private async toView(user: UserRecord): Promise<ProfileView> {
    return {
      id: user.id,
      role: user.role,
      fullName: user.fullName,
      phone: user.phoneNormalized,
      staffId: user.role === 'extension_worker' ? user.staffId : null,
      woredas: await this.users.woredaNames(user.woredaIds),
    };
  }
}
