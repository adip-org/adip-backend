import { Injectable } from '@nestjs/common';
import type { DatabaseError, Pool, PoolClient } from 'pg';
import {
  ConflictError,
  InjectPool,
  ValidationError,
  isRole,
  withTransaction,
} from '@app/common';
import {
  isAccountStatus,
  type AdminArea,
  type NewUser,
  type ProfileChanges,
  type UserRecord,
  type WoredaRef,
} from './domain/user';

interface UserRow {
  id: string;
  full_name: string;
  phone_normalized: string;
  password_hash: string;
  role: string;
  status: string;
  woreda_ids: string[] | null;
  staff_id: string | null;
}

// Farmers carry their own woreda; workers carry their current assignments.
const SELECT_USER = `
  SELECT u.id, u.full_name, u.phone_normalized, u.password_hash, u.role, u.status,
         u.staff_id,
         CASE
           WHEN u.role = 'farmer' THEN ARRAY_REMOVE(ARRAY[u.woreda_id], NULL)
           ELSE COALESCE(
             (SELECT ARRAY_AGG(a.area_id ORDER BY a.area_id)
                FROM auth.worker_assignments a
               WHERE a.worker_id = u.id),
             '{}')
         END AS woreda_ids
    FROM auth.users u`;

const UNIQUE_VIOLATION = '23505';

/** Thrown when a phone number is already registered. */
export class PhoneTakenError extends ConflictError {
  constructor() {
    super('An account with this phone number already exists.', 'PHONE_TAKEN');
  }
}

/** The invite code is unknown, already used, or for a different woreda. */
export class InvalidInviteCodeError extends ValidationError {
  constructor() {
    super({ inviteCode: ['This invite code is not valid.'] });
  }
}

const INSERT_USER = `
  INSERT INTO auth.users
    (id, full_name, phone_normalized, password_hash, role, status,
     woreda_id, requested_woreda_id)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`;

/** auth schema only. Parameterized SQL only. */
@Injectable()
export class UsersRepository {
  constructor(@InjectPool() private readonly pool: Pool) {}

  async findByPhone(phoneNormalized: string): Promise<UserRecord | null> {
    const { rows } = await this.pool.query<UserRow>(
      `${SELECT_USER} WHERE u.phone_normalized = $1`,
      [phoneNormalized],
    );
    return rows[0] ? this.toRecord(rows[0]) : null;
  }

  async findById(id: string): Promise<UserRecord | null> {
    const { rows } = await this.pool.query<UserRow>(
      `${SELECT_USER} WHERE u.id = $1`,
      [id],
    );
    return rows[0] ? this.toRecord(rows[0]) : null;
  }

  /**
   * One level of the region › zone › woreda hierarchy, alphabetical:
   * regions when parentId is null, otherwise the children of parentId.
   */
  async listAreas(parentId: string | null): Promise<AdminArea[]> {
    const { rows } = await this.pool.query<AdminArea>(
      `SELECT id, name, level FROM auth.admin_areas
        WHERE parent_id IS NOT DISTINCT FROM $1
        ORDER BY name, id`,
      [parentId],
    );
    return rows;
  }

  /** True when the id is a woreda (the only level users can belong to). */
  async isWoreda(id: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `SELECT 1 FROM auth.admin_areas WHERE id = $1 AND level = 'woreda'`,
      [id],
    );
    return (rowCount ?? 0) > 0;
  }

  /** Inserts a user. The unique phone constraint, not a pre-check, decides duplicates. */
  async create(user: NewUser): Promise<void> {
    await this.insertUser(this.pool, user);
  }

  /**
   * Creates a pending worker and redeems their invite code in ONE transaction.
   * The code must exist, be unused, and (if locked) match the requested woreda;
   * otherwise nothing is saved. The unique used_by column makes a code single-use
   * even when two sign-ups race.
   */
  async createWorkerWithInvite(user: NewUser, code: string): Promise<void> {
    await withTransaction(this.pool, async (client) => {
      await this.insertUser(client, user);
      const { rowCount } = await client.query(
        `UPDATE auth.invite_codes
            SET used_by = $1, used_at = now()
          WHERE code = $2
            AND used_by IS NULL
            AND (woreda_id IS NULL OR woreda_id = $3)`,
        [user.id, code, user.requestedWoredaId],
      );
      if (!rowCount) throw new InvalidInviteCodeError();
    });
  }

  /** Woreda names for display, alphabetical. Unknown ids are skipped. */
  async woredaNames(ids: readonly string[]): Promise<WoredaRef[]> {
    if (ids.length === 0) return [];
    const { rows } = await this.pool.query<WoredaRef>(
      `SELECT w.id, w.name, z.name AS zone, r.name AS region
         FROM auth.admin_areas w
         LEFT JOIN auth.admin_areas z ON z.id = w.parent_id AND z.level = 'zone'
         LEFT JOIN auth.admin_areas r ON r.id = z.parent_id AND r.level = 'region'
        WHERE w.id = ANY($1::uuid[])
        ORDER BY w.name, w.id`,
      [ids],
    );
    return rows;
  }

  /**
   * Applies the user's own profile changes. Only the given fields change.
   * woredaId is written for farmers only (the service enforces who may send it).
   * The unique phone constraint, not a pre-check, decides duplicates.
   */
  async updateProfile(id: string, changes: ProfileChanges): Promise<void> {
    try {
      await this.pool.query(
        `UPDATE auth.users
            SET full_name        = COALESCE($2, full_name),
                phone_normalized = COALESCE($3, phone_normalized),
                woreda_id        = CASE WHEN role = 'farmer'
                                        THEN COALESCE($4::uuid, woreda_id)
                                        ELSE woreda_id END
          WHERE id = $1`,
        [
          id,
          changes.fullName ?? null,
          changes.phoneNormalized ?? null,
          changes.woredaId ?? null,
        ],
      );
    } catch (err) {
      if ((err as DatabaseError).code === UNIQUE_VIOLATION) {
        throw new PhoneTakenError();
      }
      throw err;
    }
  }

  async updatePasswordHash(id: string, passwordHash: string): Promise<void> {
    await this.pool.query(
      `UPDATE auth.users SET password_hash = $2 WHERE id = $1`,
      [id, passwordHash],
    );
  }

  /** When the account was created (own-account export, CR-015). */
  async findCreatedAt(id: string): Promise<string | null> {
    const { rows } = await this.pool.query<{ created_at: Date }>(
      `SELECT created_at FROM auth.users WHERE id = $1`,
      [id],
    );
    return rows[0] ? rows[0].created_at.toISOString() : null;
  }

  private async insertUser(
    db: Pool | PoolClient,
    user: NewUser,
  ): Promise<void> {
    try {
      await db.query(INSERT_USER, [
        user.id,
        user.fullName,
        user.phoneNormalized,
        user.passwordHash,
        user.role,
        user.status,
        user.woredaId,
        user.requestedWoredaId,
      ]);
    } catch (err) {
      if ((err as DatabaseError).code === UNIQUE_VIOLATION) {
        throw new PhoneTakenError();
      }
      throw err;
    }
  }

  private toRecord(row: UserRow): UserRecord {
    if (!isRole(row.role)) throw new Error('auth.users has an unknown role');
    if (!isAccountStatus(row.status)) {
      throw new Error('auth.users has an unknown status');
    }
    return {
      id: row.id,
      fullName: row.full_name,
      phoneNormalized: row.phone_normalized,
      passwordHash: row.password_hash,
      role: row.role,
      status: row.status,
      woredaIds: row.woreda_ids ?? [],
      staffId: row.staff_id,
    };
  }
}
