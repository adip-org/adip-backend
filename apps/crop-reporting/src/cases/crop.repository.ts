import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import {
  ConflictError,
  InjectPool,
  NotFoundError,
  ValidationError,
  withTransaction,
} from '@app/common';
import {
  AssessmentDto,
  CaseDto,
  CasePageDto,
  LookupPageDto,
  ReplyDto,
  WorkerRepliedDto,
} from './dto/crop.dto';
import { ValidatedPhoto } from './photo-storage';

interface CaseRow {
  id: string;
  farmer_id: string;
  woreda_id: string;
  woreda_name: string | null;
  crop_id: string;
  crop_name: string;
  symptoms: string;
  status: 'submitted' | 'assessed' | 'referred' | 'answered';
  referral_pending: boolean;
  created_at: Date;
  referred_at: Date | null;
  assessment_snapshot: AssessmentDto | null;
  reply_snapshot: ReplyDto | null;
  photo_id: string | null;
}

export interface PhotoMeta {
  id: string;
  caseId: string;
  farmerId: string;
  woredaId: string;
  storageKey: string;
  mime: string;
}

function encodeCursor(createdAt: Date, id: string): string {
  return Buffer.from(`${createdAt.toISOString()}|${id}`).toString('base64url');
}

function decodeCursor(cursor?: string): { createdAt: string; id: string } | null {
  if (!cursor) return null;
  try {
    const raw = Buffer.from(cursor, 'base64url').toString('utf8');
    const [createdAt, id] = raw.split('|');
    if (!createdAt || !id) return null;
    return { createdAt, id };
  } catch {
    return null;
  }
}

function mapCaseRow(r: CaseRow): CaseDto {
  return {
    id: r.id,
    cropName: r.crop_name,
    symptoms: r.symptoms,
    status: r.status,
    photoId: r.photo_id,
    referralPending: r.referral_pending,
    assessment: r.assessment_snapshot,
    workerReply: r.reply_snapshot,
    createdAt: r.created_at.toISOString(),
    referredAt: r.referred_at ? r.referred_at.toISOString() : null,
    ...(r.woreda_name ? { woredaName: r.woreda_name } : {}),
  };
}

const CASE_SELECT = `
  SELECT
    c.id, c.farmer_id, c.woreda_id, a.name AS woreda_name,
    c.crop_id, cr.name AS crop_name, c.symptoms, c.status,
    c.referral_pending, c.created_at, c.referred_at,
    c.assessment_snapshot, c.reply_snapshot,
    p.id AS photo_id
  FROM crop_reporting.cases c
  JOIN crop_reporting.crops cr ON cr.id = c.crop_id
  LEFT JOIN auth.admin_areas a ON a.id = c.woreda_id
  LEFT JOIN crop_reporting.photos p ON p.case_id = c.id
`;

@Injectable()
export class CropRepository {
  constructor(@InjectPool() private readonly pool: Pool) {}

  async listAdminAreas(cursor?: string, limit = 20): Promise<LookupPageDto> {
    const safeLimit = Math.min(Math.max(limit, 1), 100);
    const params: unknown[] = [safeLimit + 1];
    let where = "WHERE level = 'woreda'";
    if (cursor) {
      where += ' AND (name, id) > ($2, $3)';
      const [name, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
      params.push(name ?? '', id ?? '00000000-0000-0000-0000-000000000000');
    }
    const { rows } = await this.pool.query<{ id: string; name: string }>(
      `SELECT id, name FROM auth.admin_areas ${where} ORDER BY name ASC, id ASC LIMIT $1`,
      params,
    );
    const hasMore = rows.length > safeLimit;
    const items = hasMore ? rows.slice(0, safeLimit) : rows;
    const last = items.at(-1);
    return {
      items,
      nextCursor:
        hasMore && last
          ? Buffer.from(`${last.name}|${last.id}`).toString('base64url')
          : null,
    };
  }

  async listCrops(cursor?: string, limit = 20): Promise<LookupPageDto> {
    const safeLimit = Math.min(Math.max(limit, 1), 100);
    const params: unknown[] = [safeLimit + 1];
    let where = '';
    if (cursor) {
      where = 'WHERE (name, id) > ($2, $3)';
      const [name, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
      params.push(name ?? '', id ?? '00000000-0000-0000-0000-000000000000');
    }
    const { rows } = await this.pool.query<{ id: string; name: string }>(
      `SELECT id, name FROM crop_reporting.crops ${where} ORDER BY name ASC, id ASC LIMIT $1`,
      params,
    );
    const hasMore = rows.length > safeLimit;
    const items = hasMore ? rows.slice(0, safeLimit) : rows;
    const last = items.at(-1);
    return {
      items,
      nextCursor:
        hasMore && last
          ? Buffer.from(`${last.name}|${last.id}`).toString('base64url')
          : null,
    };
  }

  async saveCase(
    caseId: string,
    farmerId: string,
    cropId: string,
    woredaId: string,
    symptoms: string,
  ): Promise<CaseDto> {
    const normalizedSymptoms = symptoms.trim();
    return withTransaction(this.pool, async (client) => {
      const cropCheck = await client.query(
        'SELECT 1 FROM crop_reporting.crops WHERE id = $1',
        [cropId],
      );
      if (!cropCheck.rowCount) {
        throw new ValidationError({ cropId: ['Unknown crop.'] });
      }
      const areaCheck = await client.query(
        'SELECT 1 FROM auth.admin_areas WHERE id = $1',
        [woredaId],
      );
      if (!areaCheck.rowCount) {
        throw new ValidationError({ woredaId: ['Unknown woreda.'] });
      }

      const existing = await client.query<CaseRow>(
        `${CASE_SELECT} WHERE c.id = $1 FOR UPDATE OF c`,
        [caseId],
      );
      if (existing.rowCount) {
        const row = existing.rows[0];
        if (
          row.farmer_id === farmerId &&
          row.crop_id === cropId &&
          row.woreda_id === woredaId &&
          row.symptoms === normalizedSymptoms
        ) {
          return mapCaseRow(row);
        }
        throw new ConflictError('Case ID already exists with different content.');
      }

      await client.query(
        `INSERT INTO crop_reporting.cases
           (id, farmer_id, woreda_id, crop_id, symptoms, status)
         VALUES ($1, $2, $3, $4, $5, 'submitted')`,
        [caseId, farmerId, woredaId, cropId, normalizedSymptoms],
      );

      const created = await client.query<CaseRow>(`${CASE_SELECT} WHERE c.id = $1`, [
        caseId,
      ]);
      return mapCaseRow(created.rows[0]);
    });
  }

  async listCasesForFarmer(
    farmerId: string,
    cursor?: string,
    limit = 20,
  ): Promise<CasePageDto> {
    const safeLimit = Math.min(Math.max(limit, 1), 100);
    const decoded = decodeCursor(cursor);
    const params: unknown[] = [farmerId, safeLimit + 1];
    let cursorClause = '';
    if (decoded) {
      cursorClause = 'AND (c.created_at, c.id) < ($3, $4)';
      params.push(decoded.createdAt, decoded.id);
    }

    const { rows } = await this.pool.query<CaseRow>(
      `${CASE_SELECT}
       WHERE c.farmer_id = $1 ${cursorClause}
       ORDER BY c.created_at DESC, c.id DESC
       LIMIT $2`,
      params,
    );
    const hasMore = rows.length > safeLimit;
    const slice = hasMore ? rows.slice(0, safeLimit) : rows;
    const last = slice.at(-1);
    return {
      items: slice.map(mapCaseRow),
      nextCursor: hasMore && last ? encodeCursor(last.created_at, last.id) : null,
    };
  }

  async listCasesScoped(
    woredaIds: string[],
    opts: { from?: string; to?: string; status?: string; cursor?: string; limit?: number },
  ): Promise<CasePageDto> {
    if (!woredaIds.length) return { items: [], nextCursor: null };
    const safeLimit = Math.min(Math.max(opts.limit ?? 20, 1), 100);
    const params: unknown[] = [woredaIds, safeLimit + 1];
    const clauses = ['c.woreda_id = ANY($1::uuid[])'];

    if (opts.from) {
      params.push(opts.from);
      clauses.push(`c.created_at >= $${params.length}`);
    }
    if (opts.to) {
      params.push(opts.to);
      clauses.push(`c.created_at < $${params.length}`);
    }
    if (opts.status) {
      params.push(opts.status);
      clauses.push(`c.status = $${params.length}`);
    }
    const decoded = decodeCursor(opts.cursor);
    if (decoded) {
      params.push(decoded.createdAt, decoded.id);
      clauses.push(
        `(c.created_at, c.id) < ($${params.length - 1}, $${params.length})`,
      );
    }

    const { rows } = await this.pool.query<CaseRow>(
      `${CASE_SELECT}
       WHERE ${clauses.join(' AND ')}
       ORDER BY c.created_at DESC, c.id DESC
       LIMIT $2`,
      params,
    );
    const hasMore = rows.length > safeLimit;
    const slice = hasMore ? rows.slice(0, safeLimit) : rows;
    const last = slice.at(-1);
    return {
      items: slice.map(mapCaseRow),
      nextCursor: hasMore && last ? encodeCursor(last.created_at, last.id) : null,
    };
  }

  async getCaseForFarmer(caseId: string, farmerId: string): Promise<CaseDto> {
    const { rows } = await this.pool.query<CaseRow>(
      `${CASE_SELECT} WHERE c.id = $1 AND c.farmer_id = $2`,
      [caseId, farmerId],
    );
    if (!rows.length) throw new NotFoundError();
    return mapCaseRow(rows[0]);
  }

  async getCaseInternal(caseId: string, woredaIds?: string[]): Promise<CaseDto> {
    const { rows } = await this.pool.query<CaseRow>(`${CASE_SELECT} WHERE c.id = $1`, [
      caseId,
    ]);
    if (!rows.length) throw new NotFoundError();
    const row = rows[0];
    if (woredaIds && !woredaIds.includes(row.woreda_id)) {
      throw new NotFoundError();
    }
    return mapCaseRow(row);
  }

  async attachPhotoAndQueueAssessment(
    caseId: string,
    farmerId: string,
    idempotencyKey: string,
    photoId: string,
    storageKey: string,
    photo: ValidatedPhoto,
  ): Promise<CaseDto> {
    const route = `POST:/cases/${caseId}/photos`;
    const reqHash = photo.sha256;

    return withTransaction(this.pool, async (client) => {
      const caseRes = await client.query<CaseRow>(
        `${CASE_SELECT} WHERE c.id = $1 AND c.farmer_id = $2 FOR UPDATE OF c`,
        [caseId, farmerId],
      );
      if (!caseRes.rowCount) throw new NotFoundError();

      const keyRes = await client.query<{
        request_hash: string;
        state: string;
        response: CaseDto | null;
      }>(
        `SELECT request_hash, state, response
         FROM crop_reporting.mutation_keys
         WHERE actor_id = $1 AND route = $2 AND key = $3
         FOR UPDATE`,
        [farmerId, route, idempotencyKey],
      );
      if (keyRes.rowCount) {
        const existing = keyRes.rows[0];
        if (existing.request_hash !== reqHash) {
          throw new ConflictError('Idempotency key reused with different photo.');
        }
        if (existing.state === 'completed' && existing.response) {
          return existing.response;
        }
        throw new ConflictError('Upload already in progress.');
      }

      if (caseRes.rows[0].photo_id) {
        throw new ConflictError('This case already has a photo.');
      }

      await client.query(
        `INSERT INTO crop_reporting.mutation_keys
           (actor_id, route, key, request_hash, state)
         VALUES ($1, $2, $3, $4, 'in_progress')`,
        [farmerId, route, idempotencyKey, reqHash],
      );

      await client.query(
        `INSERT INTO crop_reporting.photos
           (id, case_id, storage_key, mime, bytes, width, height, sha256)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          photoId,
          caseId,
          storageKey,
          photo.mime,
          photo.bytes,
          photo.width,
          photo.height,
          photo.sha256,
        ],
      );

      const attemptId = randomUUID();
      await client.query(
        `INSERT INTO crop_reporting.jobs
           (id, case_id, kind, attempt_id, payload, state)
         VALUES ($1, $2, 'assessment', $3, $4::jsonb, 'queued')`,
        [
          randomUUID(),
          caseId,
          attemptId,
          JSON.stringify({
            attemptId,
            caseId,
            photoId,
            cropId: caseRes.rows[0].crop_id,
          }),
        ],
      );

      const updated = await client.query<CaseRow>(`${CASE_SELECT} WHERE c.id = $1`, [
        caseId,
      ]);
      const dto = mapCaseRow(updated.rows[0]);

      await client.query(
        `UPDATE crop_reporting.mutation_keys
         SET state = 'completed', response = $4::jsonb
         WHERE actor_id = $1 AND route = $2 AND key = $3`,
        [farmerId, route, idempotencyKey, JSON.stringify(dto)],
      );
      return dto;
    });
  }

  async getPhotoMeta(caseId: string, photoId: string): Promise<PhotoMeta> {
    const { rows } = await this.pool.query<{
      id: string;
      case_id: string;
      farmer_id: string;
      woreda_id: string;
      storage_key: string;
      mime: string;
    }>(
      `SELECT p.id, p.case_id, c.farmer_id, c.woreda_id, p.storage_key, p.mime
       FROM crop_reporting.photos p
       JOIN crop_reporting.cases c ON c.id = p.case_id
       WHERE p.case_id = $1 AND p.id = $2`,
      [caseId, photoId],
    );
    if (!rows.length) throw new NotFoundError();
    const r = rows[0];
    return {
      id: r.id,
      caseId: r.case_id,
      farmerId: r.farmer_id,
      woredaId: r.woreda_id,
      storageKey: r.storage_key,
      mime: r.mime,
    };
  }

  async verifyAttemptAccess(
    attemptId: string,
    caseId: string,
    photoId: string,
  ): Promise<boolean> {
    const res = await this.pool.query(
      `SELECT 1 FROM crop_reporting.jobs
       WHERE attempt_id = $1 AND case_id = $2 AND payload->>'photoId' = $3`,
      [attemptId, caseId, photoId],
    );
    return (res.rowCount ?? 0) > 0;
  }

  async requestManualReferral(
    caseId: string,
    farmerId: string,
    idempotencyKey: string,
  ): Promise<CaseDto> {
    const route = `POST:/cases/${caseId}/refer`;
    return withTransaction(this.pool, async (client) => {
      const caseRes = await client.query<CaseRow>(
        `${CASE_SELECT} WHERE c.id = $1 AND c.farmer_id = $2 FOR UPDATE OF c`,
        [caseId, farmerId],
      );
      if (!caseRes.rowCount) throw new NotFoundError();
      const row = caseRes.rows[0];

      const keyRes = await client.query<{
        state: string;
        response: CaseDto | null;
      }>(
        `SELECT state, response
         FROM crop_reporting.mutation_keys
         WHERE actor_id = $1 AND route = $2 AND key = $3`,
        [farmerId, route, idempotencyKey],
      );
      if (keyRes.rowCount && keyRes.rows[0].response) {
        return keyRes.rows[0].response;
      }

      if (row.status === 'referred' || row.status === 'answered') {
        return mapCaseRow(row);
      }

      if (!row.referral_pending) {
        await client.query(
          'UPDATE crop_reporting.cases SET referral_pending = true WHERE id = $1',
          [caseId],
        );
        const existingJob = await client.query(
          `SELECT 1 FROM crop_reporting.jobs
           WHERE case_id = $1 AND kind = 'referral' AND state IN ('queued', 'leased')`,
          [caseId],
        );
        if (!existingJob.rowCount) {
          const attemptId = randomUUID();
          await client.query(
            `INSERT INTO crop_reporting.jobs
               (id, case_id, kind, attempt_id, payload, state)
             VALUES ($1, $2, 'referral', $3, $4::jsonb, 'queued')`,
            [
              randomUUID(),
              caseId,
              attemptId,
              JSON.stringify({
                caseId,
                farmerId: row.farmer_id,
                woredaId: row.woreda_id,
                reason: 'farmer_requested',
              }),
            ],
          );
        }
      }

      const updated = await client.query<CaseRow>(`${CASE_SELECT} WHERE c.id = $1`, [
        caseId,
      ]);
      const dto = mapCaseRow(updated.rows[0]);
      await client.query(
        `INSERT INTO crop_reporting.mutation_keys
           (actor_id, route, key, request_hash, state, response)
         VALUES ($1, $2, $3, $4, 'completed', $5::jsonb)
         ON CONFLICT (actor_id, route, key) DO NOTHING`,
        [farmerId, route, idempotencyKey, caseId, JSON.stringify(dto)],
      );
      return dto;
    });
  }

  async projectWorkerReply(
    event: WorkerRepliedDto,
    reply: ReplyDto,
  ): Promise<void> {
    await withTransaction(this.pool, async (client) => {
      const seen = await client.query(
        'SELECT 1 FROM crop_reporting.processed_events WHERE event_id = $1',
        [event.eventId],
      );
      if (seen.rowCount) return;

      const caseRes = await client.query<{ id: string; farmer_id: string }>(
        'SELECT id, farmer_id FROM crop_reporting.cases WHERE id = $1 FOR UPDATE',
        [event.caseId],
      );
      if (!caseRes.rowCount || caseRes.rows[0].farmer_id !== event.recipientId) {
        throw new NotFoundError();
      }

      await client.query(
        `UPDATE crop_reporting.cases
         SET status = 'answered',
             referral_pending = false,
             reply_snapshot = $2::jsonb
         WHERE id = $1`,
        [event.caseId, JSON.stringify(reply)],
      );

      await client.query(
        'INSERT INTO crop_reporting.processed_events (event_id) VALUES ($1)',
        [event.eventId],
      );
    });
  }
}
