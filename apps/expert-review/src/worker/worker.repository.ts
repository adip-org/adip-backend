import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Pool, PoolClient } from 'pg';
import {
  ConflictError,
  InjectPool,
  NotFoundError,
  ValidationError,
  withTransaction,
} from '@app/common';
import { CorrectionVerdict, ReplyDto } from './dto/worker.dto';

export interface StoredReply {
  id: string;
  action: 'advise' | 'request_clearer_photo';
  message: string;
  createdAt: string;
  caseId: string;
  correctionVerdict: CorrectionVerdict | null;
  correctedLabel: string | null;
}

export interface ReferralRecord {
  id: string;
  caseId: string;
  farmerId: string;
  woredaId: string;
  reason: string;
  status: 'open' | 'answered' | 'cancelled';
  createdAt: Date;
  reply: StoredReply | null;
}

export interface StoredMutation {
  hash: string;
  response: ReplyDto | null;
}

export interface CommitReplyInput {
  referralId: string;
  workerId: string;
  woredaIds: string[];
  idempotencyKey: string;
  requestHash: string;
  action: 'advise' | 'request_clearer_photo';
  message: string;
  correctionVerdict: CorrectionVerdict | null;
  correctedLabel: string | null;
  /** Internal only: stored on the reply row, never returned in ReplyDto. */
  correctionNote: string | null;
}

interface ReferralSqlRow {
  id: string;
  case_id: string;
  farmer_id: string;
  woreda_id: string;
  reason: string;
  status: 'open' | 'answered' | 'cancelled';
  created_at: Date;
  reply_id: string | null;
  action: 'advise' | 'request_clearer_photo' | null;
  message: string | null;
  reply_created_at: Date | null;
  correction_verdict: CorrectionVerdict | null;
  corrected_label: string | null;
}

const REFERRAL_SELECT = `
  SELECT r.id, r.case_id, r.farmer_id, r.woreda_id, r.reason, r.status, r.created_at,
         p.id AS reply_id, p.action, p.message, p.created_at AS reply_created_at,
         p.correction_verdict, p.corrected_label
  FROM expert_review.referrals r
  LEFT JOIN LATERAL (
    SELECT id, action, message, created_at, correction_verdict, corrected_label
    FROM expert_review.replies
    WHERE referral_id = r.id
    ORDER BY created_at DESC, id DESC
    LIMIT 1
  ) p ON true
`;

function encodeCursor(createdAt: Date, id: string): string {
  return Buffer.from(`${createdAt.toISOString()}|${id}`).toString('base64url');
}

function decodeCursor(
  cursor?: string,
): { createdAt: string; id: string } | null {
  if (!cursor) return null;
  try {
    const raw = Buffer.from(cursor, 'base64url').toString('utf8');
    const splitAt = raw.lastIndexOf('|');
    if (splitAt <= 0) return null;
    const createdAt = raw.slice(0, splitAt);
    const id = raw.slice(splitAt + 1);
    if (Number.isNaN(Date.parse(createdAt))) return null;
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        id,
      )
    ) {
      return null;
    }
    return { createdAt, id };
  } catch {
    return null;
  }
}

function mapRow(row: ReferralSqlRow): ReferralRecord {
  return {
    id: row.id,
    caseId: row.case_id,
    farmerId: row.farmer_id,
    woredaId: row.woreda_id,
    reason: row.reason,
    status: row.status,
    createdAt: row.created_at,
    reply:
      row.reply_id && row.action && row.message && row.reply_created_at
        ? {
            id: row.reply_id,
            action: row.action,
            message: row.message,
            createdAt: row.reply_created_at.toISOString(),
            caseId: row.case_id,
            correctionVerdict: row.correction_verdict,
            correctedLabel: row.corrected_label,
          }
        : null,
  };
}

function isUniqueViolation(err: unknown): boolean {
  return pgCode(err) === '23505';
}

function isCheckViolation(err: unknown): boolean {
  return pgCode(err) === '23514';
}

function pgCode(err: unknown): string | undefined {
  return typeof err === 'object' && err !== null && 'code' in err
    ? (err as { code: string }).code
    : undefined;
}

@Injectable()
export class WorkerRepository {
  constructor(@InjectPool() private readonly pool: Pool) {}

  async list(
    woredaIds: string[],
    cursor: string | undefined,
    limit: number,
  ): Promise<{ rows: ReferralRecord[]; nextCursor: string | null }> {
    if (!woredaIds.length) return { rows: [], nextCursor: null };
    const decoded = decodeCursor(cursor);
    if (cursor && !decoded) {
      throw new ValidationError({ cursor: ['cursor is invalid.'] });
    }
    const safeLimit = Math.min(Math.max(limit, 1), 100);
    const params: unknown[] = [woredaIds, safeLimit + 1];
    let cursorClause = '';
    if (decoded) {
      cursorClause = 'AND (r.created_at, r.id) < ($3::timestamptz, $4::uuid)';
      params.push(decoded.createdAt, decoded.id);
    }
    const { rows } = await this.pool.query<ReferralSqlRow>(
      `${REFERRAL_SELECT}
       WHERE r.woreda_id = ANY($1::uuid[]) AND r.status <> 'cancelled'
       ${cursorClause}
       ORDER BY r.created_at DESC, r.id DESC
       LIMIT $2`,
      params,
    );
    const hasMore = rows.length > safeLimit;
    const slice = hasMore ? rows.slice(0, safeLimit) : rows;
    const last = slice.at(-1);
    return {
      rows: slice.map(mapRow),
      nextCursor:
        hasMore && last ? encodeCursor(last.created_at, last.id) : null,
    };
  }

  async getById(referralId: string): Promise<ReferralRecord | null> {
    const { rows } = await this.pool.query<ReferralSqlRow>(
      `${REFERRAL_SELECT} WHERE r.id = $1`,
      [referralId],
    );
    return rows[0] ? mapRow(rows[0]) : null;
  }

  /**
   * CR-007: first time a worker opens the referral detail, stamp it. From
   * then on the farmer can no longer edit or delete the report. Idempotent:
   * later opens keep the first opener/time. Cancelled referrals (farmer
   * deleted the report) are not stamped.
   */
  async markOpened(referralId: string, workerId: string): Promise<void> {
    await this.pool.query(
      `UPDATE expert_review.referrals
       SET opened_at = COALESCE(opened_at, now()),
           opened_by = COALESCE(opened_by, $2)
       WHERE id = $1 AND status = 'open'`,
      [referralId, workerId],
    );
  }

  async getReplyById(replyId: string): Promise<StoredReply | null> {
    const { rows } = await this.pool.query<{
      id: string;
      action: 'advise' | 'request_clearer_photo';
      message: string;
      created_at: Date;
      case_id: string;
      correction_verdict: CorrectionVerdict | null;
      corrected_label: string | null;
    }>(
      `SELECT id, action, message, created_at, case_id,
              correction_verdict, corrected_label
       FROM expert_review.replies
       WHERE id = $1`,
      [replyId],
    );
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      action: row.action,
      message: row.message,
      createdAt: row.created_at.toISOString(),
      caseId: row.case_id,
      correctionVerdict: row.correction_verdict,
      correctedLabel: row.corrected_label,
    };
  }

  async getMutation(
    actorId: string,
    route: string,
    key: string,
  ): Promise<StoredMutation | null> {
    const { rows } = await this.pool.query<{
      request_hash: string;
      response: ReplyDto | null;
    }>(
      `SELECT request_hash, response
       FROM expert_review.mutation_keys
       WHERE actor_id = $1 AND route = $2 AND key = $3`,
      [actorId, route, key],
    );
    if (!rows[0]) return null;
    return { hash: rows[0].request_hash, response: rows[0].response };
  }

  /** Lock the referral, then write the reply and outbox together. Does not deliver the event. */
  async commitReply(input: CommitReplyInput): Promise<ReplyDto> {
    const route = replyRoute(input.referralId);
    try {
      return await withTransaction(this.pool, (client) =>
        this.insertReply(client, input, route),
      );
    } catch (err) {
      if (isUniqueViolation(err)) throw new ConflictError();
      if (isCheckViolation(err)) {
        throw new ValidationError({
          message: ['Message must not be empty.'],
        });
      }
      throw err;
    }
  }

  private async insertReply(
    client: PoolClient,
    input: CommitReplyInput,
    route: string,
  ): Promise<ReplyDto> {
    const locked = await client.query<{
      woreda_id: string;
      farmer_id: string;
      case_id: string;
      status: 'open' | 'answered' | 'cancelled';
    }>(
      `SELECT woreda_id, farmer_id, case_id, status
       FROM expert_review.referrals
       WHERE id = $1
       FOR UPDATE`,
      [input.referralId],
    );
    if (
      !locked.rowCount ||
      !input.woredaIds.includes(locked.rows[0].woreda_id)
    ) {
      throw new NotFoundError();
    }
    if (locked.rows[0].status === 'cancelled') {
      // CR-007: farmer deleted the report before it was opened.
      throw new ConflictError(
        'This report was deleted by the farmer and can no longer be answered.',
      );
    }

    const key = await client.query<{
      request_hash: string;
      response: ReplyDto | null;
    }>(
      `SELECT request_hash, response
       FROM expert_review.mutation_keys
       WHERE actor_id = $1 AND route = $2 AND key = $3`,
      [input.workerId, route, input.idempotencyKey],
    );
    if (key.rowCount) {
      const row = key.rows[0];
      if (row.request_hash !== input.requestHash || !row.response) {
        throw new ConflictError();
      }
      return row.response;
    }

    // One reply per round (CR-006): an answered referral cannot be
    // replied to again, but a referral reopened after a clearer photo
    // (status open, earlier reply on file) accepts a new reply.
    if (locked.rows[0].status === 'answered') throw new ConflictError();

    const replyId = randomUUID();
    const inserted = await client.query<{
      id: string;
      action: 'advise' | 'request_clearer_photo';
      message: string;
      created_at: Date;
      case_id: string;
      correction_verdict: CorrectionVerdict | null;
      corrected_label: string | null;
    }>(
      `INSERT INTO expert_review.replies
         (id, referral_id, case_id, worker_id, action, message,
          correction_verdict, corrected_label, correction_note)
       VALUES ($1, $2, $3, $4, $5, btrim($6), $7, $8, $9)
       RETURNING id, action, message, created_at, case_id,
                 correction_verdict, corrected_label`,
      [
        replyId,
        input.referralId,
        locked.rows[0].case_id,
        input.workerId,
        input.action,
        input.message,
        input.correctionVerdict,
        input.correctedLabel,
        input.correctionNote,
      ],
    );
    const reply = inserted.rows[0];
    const dto: ReplyDto = {
      id: reply.id,
      action: reply.action,
      message: reply.message,
      createdAt: reply.created_at.toISOString(),
      caseId: reply.case_id,
      correctionVerdict: reply.correction_verdict,
      correctedLabel: reply.corrected_label,
    };

    await client.query(
      `UPDATE expert_review.referrals
       SET status = 'answered', answered_at = $2,
           opened_at = COALESCE(opened_at, $2),
           opened_by = COALESCE(opened_by, $3)
       WHERE id = $1`,
      [input.referralId, reply.created_at, input.workerId],
    );
    await client.query(
      `INSERT INTO expert_review.outbox
         (event_id, case_id, reply_id, recipient_id, occurred_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        randomUUID(),
        locked.rows[0].case_id,
        replyId,
        locked.rows[0].farmer_id,
        reply.created_at,
      ],
    );
    await client.query(
      `INSERT INTO expert_review.mutation_keys
         (actor_id, route, key, request_hash, state, response)
       VALUES ($1, $2, $3, $4, 'completed', $5::jsonb)`,
      [
        input.workerId,
        route,
        input.idempotencyKey,
        input.requestHash,
        JSON.stringify(dto),
      ],
    );
    return dto;
  }
}

export function replyRoute(referralId: string): string {
  return `POST:/worker/referrals/${referralId}/reply`;
}
