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

/** A worker waiting for an office decision (CR-011, internal only). */
export interface PendingWorker {
  id: string;
  fullName: string;
  phone: string;
  requestedWoredaId: string | null;
  createdAt: string;
}

export type ApproveWorkerOutcome =
  | { kind: 'approved' | 'already_active'; woredaIds: string[] }
  | { kind: 'not_found' | 'not_pending' };

export type RejectWorkerOutcome =
  'rejected' | 'already_rejected' | 'not_found' | 'not_pending';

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

  /** Pending workers, oldest sign-up first. Internal office use (CR-011). */
  async listPendingWorkers(limit = 100): Promise<PendingWorker[]> {
    const { rows } = await this.pool.query<{
      id: string;
      full_name: string;
      phone_normalized: string;
      requested_woreda_id: string | null;
      created_at: Date;
    }>(
      `SELECT id, full_name, phone_normalized, requested_woreda_id, created_at
         FROM auth.users
        WHERE role = 'extension_worker' AND status = 'pending_approval'
        ORDER BY created_at, id
        LIMIT $1`,
      [limit],
    );
    return rows.map((row) => ({
      id: row.id,
      fullName: row.full_name,
      phone: row.phone_normalized,
      requestedWoredaId: row.requested_woreda_id,
      createdAt: row.created_at.toISOString(),
    }));
  }

  /**
   * Approves a pending worker in ONE transaction: status -> active,
   * optional staff ID recorded, woreda assignments inserted (default:
   * the requested woreda). The row lock makes concurrent decisions
   * safe; approving an already-active worker changes nothing and
   * returns the current assignments (safe retry).
   */
  async approveWorker(
    id: string,
    woredaIds: string[] | null,
    staffId: string | null,
  ): Promise<ApproveWorkerOutcome> {
    return withTransaction(this.pool, async (client) => {
      const { rows } = await client.query<{
        role: string;
        status: string;
        requested_woreda_id: string | null;
      }>(
        `SELECT role, status, requested_woreda_id
           FROM auth.users WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const row = rows[0];
      if (!row || row.role !== 'extension_worker') {
        return { kind: 'not_found' } as const;
      }
      if (row.status === 'active') {
        const assigned = await client.query<{ area_id: string }>(
          `SELECT area_id FROM auth.worker_assignments
            WHERE worker_id = $1 ORDER BY area_id`,
          [id],
        );
        return {
          kind: 'already_active',
          woredaIds: assigned.rows.map((r) => r.area_id),
        } as const;
      }
      if (row.status !== 'pending_approval') {
        return { kind: 'not_pending' } as const;
      }
      const ids =
        woredaIds ?? (row.requested_woreda_id ? [row.requested_woreda_id] : []);
      await client.query(
        `UPDATE auth.users
            SET status = 'active',
                staff_id = COALESCE($2, staff_id)
          WHERE id = $1`,
        [id, staffId],
      );
      if (ids.length) {
        await client.query(
          `INSERT INTO auth.worker_assignments (worker_id, area_id)
           SELECT $1, unnest($2::uuid[])
           ON CONFLICT DO NOTHING`,
          [id, ids],
        );
      }
      return { kind: 'approved', woredaIds: [...ids].sort() } as const;
    });
  }

  /**
   * Rejects a pending worker (status -> 'rejected') under the same row
   * lock. Repeating a rejection changes nothing. An active worker is
   * 'not_pending': removing a working account is suspension, not this.
   */
  async rejectWorker(id: string): Promise<RejectWorkerOutcome> {
    return withTransaction(this.pool, async (client) => {
      const { rows } = await client.query<{ role: string; status: string }>(
        `SELECT role, status FROM auth.users WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const row = rows[0];
      if (!row || row.role !== 'extension_worker') return 'not_found';
      if (row.status === 'rejected') return 'already_rejected';
      if (row.status !== 'pending_approval') return 'not_pending';
      await client.query(
        `UPDATE auth.users SET status = 'rejected' WHERE id = $1`,
        [id],
      );
      return 'rejected';
    });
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
