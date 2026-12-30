import { Injectable } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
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
  AssignedLocationDto,
  CaseDto,
  CasePageDto,
  LookupPageDto,
  ReplyDto,
  WorkerRepliedDto,
} from './dto/crop.dto';
import { StoredPhoto, ValidatedPhoto } from './photo-storage';

interface CaseRow {
  id: string;
  farmer_id: string;
  woreda_id: string;
  woreda_name: string | null;
  crop_id: string;
  crop_name: string;
  symptoms: string;
  status:
    'submitted' | 'assessed' | 'referred' | 'answered' | 'photo_requested';
  referral_pending: boolean;
  created_at: Date;
  referred_at: Date | null;
  assessment_snapshot: AssessmentDto | null;
  reply_snapshot: ReplyDto | null;
  photo_id: string | null;
  photo_ids: string[];
}

/** CR-013: a case may carry at most this many photos. */
export const MAX_PHOTOS_PER_CASE = 5;

export interface PhotoMeta {
  id: string;
  caseId: string;
  farmerId: string;
  woredaId: string;
  /** Cloudinary public_id; null for legacy local-disk rows. Never exposed in DTOs. */
  publicId: string | null;
  /** Cloudinary secure_url; server-side only, never exposed in DTOs. */
  secureUrl: string | null;
  mime: string;
}

function encodeCursor(createdAt: Date, id: string): string {
  return Buffer.from(`${createdAt.toISOString()}|${id}`).toString('base64url');
}

function decodeCursor(
  cursor?: string,
): { createdAt: string; id: string } | null {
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
    photoIds: r.photo_ids ?? [],
    referralPending: r.referral_pending,
    assessment: r.assessment_snapshot,
    workerReply: r.reply_snapshot,
    createdAt: r.created_at.toISOString(),
    referredAt: r.referred_at ? r.referred_at.toISOString() : null,
    ...(r.woreda_name ? { woredaName: r.woreda_name } : {}),
  };
}

// CR-013: photos are aggregated, not joined, so a case with several
// photos still yields exactly one row. photo_id is the newest photo
// (the current one); photo_ids lists every photo oldest first.
const CASE_SELECT = `
  SELECT
    c.id, c.farmer_id, c.woreda_id, a.name AS woreda_name,
    c.crop_id, cr.name AS crop_name, c.symptoms, c.status,
    c.referral_pending, c.created_at, c.referred_at,
    c.assessment_snapshot, c.reply_snapshot,
    (SELECT p.id FROM crop_reporting.photos p
      WHERE p.case_id = c.id
      ORDER BY p.created_at DESC, p.id DESC
      LIMIT 1) AS photo_id,
    COALESCE(
      (SELECT array_agg(p.id ORDER BY p.created_at ASC, p.id ASC)
         FROM crop_reporting.photos p
        WHERE p.case_id = c.id),
      '{}'::uuid[]
    ) AS photo_ids
  FROM crop_reporting.cases c
  JOIN crop_reporting.crops cr ON cr.id = c.crop_id
  LEFT JOIN auth.admin_areas a ON a.id = c.woreda_id
  WHERE c.deleted_at IS NULL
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
      const [name, id] = Buffer.from(cursor, 'base64url')
        .toString('utf8')
        .split('|');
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

  async listAssignedLocations(
    woredaIds: string[],
  ): Promise<AssignedLocationDto[]> {
    if (woredaIds.length === 0) return [];
    const { rows } = await this.pool.query<AssignedLocationDto>(
      `SELECT
         r.id   AS "regionId",
         r.name AS "regionName",
         z.id   AS "zoneId",
         z.name AS "zoneName",
         w.id   AS "woredaId",
         w.name AS "woredaName"
       FROM auth.admin_areas w
       LEFT JOIN auth.admin_areas z ON z.id = w.parent_id AND z.level = 'zone'
       LEFT JOIN auth.admin_areas r ON r.id = z.parent_id AND r.level = 'region'
       WHERE w.id = ANY($1::uuid[]) AND w.level = 'woreda'
       ORDER BY r.name ASC NULLS LAST, z.name ASC NULLS LAST, w.name ASC, w.id ASC`,
      [woredaIds],
    );
    return rows;
  }

  async listCrops(cursor?: string, limit = 20): Promise<LookupPageDto> {
    const safeLimit = Math.min(Math.max(limit, 1), 100);
    const params: unknown[] = [safeLimit + 1];
    let where = '';
    if (cursor) {
      where = 'WHERE (name, id) > ($2, $3)';
      const [name, id] = Buffer.from(cursor, 'base64url')
        .toString('utf8')
        .split('|');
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

  async createCase(
    farmerId: string,
    cropId: string,
    woredaId: string,
    symptoms: string,
    idempotencyKey?: string,
  ): Promise<CaseDto> {
    const normalizedSymptoms = symptoms.trim();
    const reqHash = createHash('sha256')
      .update(
        JSON.stringify({ cropId, woredaId, symptoms: normalizedSymptoms }),
      )
      .digest('hex');

    return withTransaction(this.pool, async (client) => {
      const refCheck = await client.query<{
        crop_exists: boolean;
        woreda_exists: boolean;
      }>(
        `SELECT
           EXISTS(SELECT 1 FROM crop_reporting.crops WHERE id = $1) AS crop_exists,
           EXISTS(SELECT 1 FROM auth.admin_areas WHERE id = $2 AND level = 'woreda') AS woreda_exists`,
        [cropId, woredaId],
      );
      if (!refCheck.rows[0]?.crop_exists) {
        throw new ValidationError({ cropId: ['Unknown crop.'] });
      }
      if (!refCheck.rows[0]?.woreda_exists) {
        throw new ValidationError({ woredaId: ['Unknown woreda.'] });
      }

      if (idempotencyKey) {
        const keyRes = await client.query<{
          request_hash: string;
          state: string;
          response: CaseDto | null;
        }>(
          `SELECT request_hash, state, response
           FROM crop_reporting.mutation_keys
           WHERE actor_id = $1 AND route = 'POST:/cases' AND key = $2
           FOR UPDATE`,
          [farmerId, idempotencyKey],
        );
        if (keyRes.rowCount) {
          const existing = keyRes.rows[0];
          if (existing.request_hash !== reqHash) {
            throw new ConflictError(
              'Idempotency key reused with different content.',
            );
          }
          if (existing.state === 'completed' && existing.response) {
            return existing.response;
          }
          throw new ConflictError('Case creation already in progress.');
        }
        await client.query(
          `INSERT INTO crop_reporting.mutation_keys
             (actor_id, route, key, request_hash, state)
           VALUES ($1, 'POST:/cases', $2, $3, 'in_progress')`,
          [farmerId, idempotencyKey, reqHash],
        );
      }

      const caseId = randomUUID();
      await client.query(
        `INSERT INTO crop_reporting.cases
           (id, farmer_id, woreda_id, crop_id, symptoms, status)
         VALUES ($1, $2, $3, $4, $5, 'submitted')`,
        [caseId, farmerId, woredaId, cropId, normalizedSymptoms],
      );

      const created = await client.query<CaseRow>(
        `${CASE_SELECT} AND c.id = $1`,
        [caseId],
      );
      const dto = mapCaseRow(created.rows[0]);

      if (idempotencyKey) {
        await client.query(
          `UPDATE crop_reporting.mutation_keys
           SET state = 'completed', response = $3::jsonb
           WHERE actor_id = $1 AND route = 'POST:/cases' AND key = $2`,
          [farmerId, idempotencyKey, JSON.stringify(dto)],
        );
      }
      return dto;
    });
  }

  async updateCase(
    caseId: string,
    farmerId: string,
    patch: { cropId?: string; woredaId?: string; symptoms?: string },
  ): Promise<CaseDto> {
    return withTransaction(this.pool, async (client) => {
      const existing = await client.query<CaseRow>(
        `${CASE_SELECT} AND c.id = $1 AND c.farmer_id = $2 FOR UPDATE OF c`,
        [caseId, farmerId],
      );
      if (!existing.rowCount) throw new NotFoundError();
      const row = existing.rows[0];
      if (row.status === 'answered' || row.reply_snapshot) {
        throw new ConflictError(
          'An extension worker has already replied to this report, so it can no longer be changed or deleted.',
        );
      }

      const nextCropId = patch.cropId ?? row.crop_id;
      const nextWoredaId = patch.woredaId ?? row.woreda_id;
      const nextSymptoms =
        patch.symptoms !== undefined ? patch.symptoms.trim() : row.symptoms;

      if (patch.cropId) {
        const cropCheck = await client.query(
          'SELECT 1 FROM crop_reporting.crops WHERE id = $1',
          [nextCropId],
        );
        if (!cropCheck.rowCount) {
          throw new ValidationError({ cropId: ['Unknown crop.'] });
        }
      }
      if (patch.woredaId) {
        const areaCheck = await client.query(
          "SELECT 1 FROM auth.admin_areas WHERE id = $1 AND level = 'woreda'",
          [nextWoredaId],
        );
        if (!areaCheck.rowCount) {
          throw new ValidationError({ woredaId: ['Unknown woreda.'] });
        }
      }

      await client.query(
        `UPDATE crop_reporting.cases
         SET crop_id = $2, woreda_id = $3, symptoms = $4
         WHERE id = $1`,
        [caseId, nextCropId, nextWoredaId, nextSymptoms],
      );

      const updated = await client.query<CaseRow>(
        `${CASE_SELECT} AND c.id = $1`,
        [caseId],
      );
      return mapCaseRow(updated.rows[0]);
    });
  }

  /**
   * CR-007 soft delete: the row stays for audit/reporting integrity but is
   * invisible to every case query (CASE_SELECT filters deleted_at), queued
   * assessment/referral jobs are failed so nothing is dispatched for it,
   * and the caller removes the photo assets. Returns the photo public_ids
   * to delete from storage.
   */
  async deleteCase(
    caseId: string,
    farmerId: string,
  ): Promise<{ photoPublicIds: string[] }> {
    return withTransaction(this.pool, async (client) => {
      const existing = await client.query<CaseRow>(
        `${CASE_SELECT} AND c.id = $1 AND c.farmer_id = $2 FOR UPDATE OF c`,
        [caseId, farmerId],
      );
      if (!existing.rowCount) throw new NotFoundError();
      const row = existing.rows[0];
      if (row.status === 'answered' || row.reply_snapshot) {
        throw new ConflictError(
          'An extension worker has already replied to this report, so it can no longer be changed or deleted.',
        );
      }
      const photos = await client.query<{ public_id: string | null }>(
        'SELECT public_id FROM crop_reporting.photos WHERE case_id = $1',
        [caseId],
      );
      await client.query(
        `UPDATE crop_reporting.cases
         SET deleted_at = now(), referral_pending = false
         WHERE id = $1`,
        [caseId],
      );
      await client.query(
        `UPDATE crop_reporting.jobs
         SET state = 'failed', lease_until = NULL
         WHERE case_id = $1 AND state IN ('queued', 'leased')`,
        [caseId],
      );
      return {
        photoPublicIds: photos.rows
          .map((r) => r.public_id)
          .filter((id): id is string => Boolean(id)),
      };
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
       AND c.farmer_id = $1 ${cursorClause}
       ORDER BY c.created_at DESC, c.id DESC
       LIMIT $2`,
      params,
    );
    const hasMore = rows.length > safeLimit;
    const slice = hasMore ? rows.slice(0, safeLimit) : rows;
    const last = slice.at(-1);
    return {
      items: slice.map(mapCaseRow),
      nextCursor:
        hasMore && last ? encodeCursor(last.created_at, last.id) : null,
    };
  }

  async listCasesScoped(
    woredaIds: string[],
    opts: {
      from?: string;
      to?: string;
      status?: string;
      cursor?: string;
      limit?: number;
    },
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
       AND ${clauses.join(' AND ')}
       ORDER BY c.created_at DESC, c.id DESC
       LIMIT $2`,
      params,
    );
    const hasMore = rows.length > safeLimit;
    const slice = hasMore ? rows.slice(0, safeLimit) : rows;
    const last = slice.at(-1);
    return {
      items: slice.map(mapCaseRow),
      nextCursor:
        hasMore && last ? encodeCursor(last.created_at, last.id) : null,
    };
  }

  async getCaseForFarmer(caseId: string, farmerId: string): Promise<CaseDto> {
    const { rows } = await this.pool.query<CaseRow>(
      `${CASE_SELECT} AND c.id = $1 AND c.farmer_id = $2`,
      [caseId, farmerId],
    );
    if (!rows.length) throw new NotFoundError();
    return mapCaseRow(rows[0]);
  }

  async getCaseInternal(
    caseId: string,
    woredaIds?: string[],
  ): Promise<CaseDto> {
    const { rows } = await this.pool.query<CaseRow>(
      `${CASE_SELECT} AND c.id = $1`,
      [caseId],
    );
    if (!rows.length) throw new NotFoundError();
    const row = rows[0];
    if (woredaIds && !woredaIds.includes(row.woreda_id)) {
      throw new NotFoundError();
    }
    return mapCaseRow(row);
  }

  /**
   * Pre-upload check so a replay, a conflict or someone else's case never
   * reaches Cloudinary. Returns the completed idempotent response for a
   * replay, or null when the upload may proceed. The attach transaction
   * re-checks everything under lock, so races still resolve there (and the
   * service deletes the just-uploaded asset if attach then fails).
   */
  async checkPhotoUpload(
    caseId: string,
    farmerId: string,
    idempotencyKey: string,
    requestHash: string,
  ): Promise<CaseDto | null> {
    const route = `POST:/cases/${caseId}/photos`;
    const caseRes = await this.pool.query<CaseRow>(
      `${CASE_SELECT} AND c.id = $1 AND c.farmer_id = $2`,
      [caseId, farmerId],
    );
    if (!caseRes.rowCount) throw new NotFoundError();

    const keyRes = await this.pool.query<{
      request_hash: string;
      state: string;
      response: CaseDto | null;
    }>(
      `SELECT request_hash, state, response
       FROM crop_reporting.mutation_keys
       WHERE actor_id = $1 AND route = $2 AND key = $3`,
      [farmerId, route, idempotencyKey],
    );
    if (keyRes.rowCount) {
      const existing = keyRes.rows[0];
      if (existing.request_hash !== requestHash) {
        throw new ConflictError('Idempotency key reused with different photo.');
      }
      if (existing.state === 'completed' && existing.response) {
        return existing.response;
      }
      throw new ConflictError('Upload already in progress.');
    }

    if (caseRes.rows[0].photo_ids.length >= MAX_PHOTOS_PER_CASE) {
      throw new ConflictError(
        `This case already has the maximum of ${MAX_PHOTOS_PER_CASE} photos.`,
      );
    }
    return null;
  }

  async attachPhotoAndQueueAssessment(
    caseId: string,
    farmerId: string,
    idempotencyKey: string,
    photoId: string,
    stored: StoredPhoto,
    photo: ValidatedPhoto,
  ): Promise<CaseDto> {
    const route = `POST:/cases/${caseId}/photos`;
    const reqHash = photo.sha256;

    return withTransaction(this.pool, async (client) => {
      const caseRes = await client.query<CaseRow>(
        `${CASE_SELECT} AND c.id = $1 AND c.farmer_id = $2 FOR UPDATE OF c`,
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
          throw new ConflictError(
            'Idempotency key reused with different photo.',
          );
        }
        if (existing.state === 'completed' && existing.response) {
          return existing.response;
        }
        throw new ConflictError('Upload already in progress.');
      }

      const isResubmission = caseRes.rows[0].status === 'photo_requested';
      const existingPhotoCount = caseRes.rows[0].photo_ids.length;
      if (existingPhotoCount >= MAX_PHOTOS_PER_CASE) {
        throw new ConflictError(
          `This case already has the maximum of ${MAX_PHOTOS_PER_CASE} photos.`,
        );
      }

      await client.query(
        `INSERT INTO crop_reporting.mutation_keys
           (actor_id, route, key, request_hash, state)
         VALUES ($1, $2, $3, $4, 'in_progress')`,
        [farmerId, route, idempotencyKey, reqHash],
      );

      // storage_key mirrors public_id for legacy readers; mime/bytes/dims
      // describe the stored (transformed JPEG) asset, sha256 the upload.
      await client.query(
        `INSERT INTO crop_reporting.photos
           (id, case_id, storage_key, public_id, secure_url,
            mime, bytes, width, height, sha256)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          photoId,
          caseId,
          stored.publicId,
          stored.publicId,
          stored.secureUrl,
          stored.mime,
          stored.bytes,
          stored.width,
          stored.height,
          photo.sha256,
        ],
      );

      // CR-013: the AI assessment runs on the FIRST photo only. Extra
      // photos are for the extension worker; re-assessing on every upload
      // would spend AI calls and could flip a result the farmer/worker
      // already saw. (Photo resubmission after request_clearer_photo,
      // CR-006, is the deliberate exception and re-queues explicitly.)
      if (existingPhotoCount === 0 || isResubmission) {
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
      }

      if (isResubmission) {
        // CR-006: the clearer photo replaces the current one (the old row
        // stays as history). Re-assess it, and re-refer the case to the
        // worker who asked for it even if the new assessment is confident:
        // the worker, not the AI, closes a photo request.
        await client.query(
          `UPDATE crop_reporting.cases
           SET status = 'submitted',
               assessment_snapshot = NULL,
               referral_pending = true
           WHERE id = $1`,
          [caseId],
        );
        const existingJob = await client.query(
          `SELECT 1 FROM crop_reporting.jobs
           WHERE case_id = $1 AND kind = 'referral'
             AND state IN ('queued', 'leased')`,
          [caseId],
        );
        if (!existingJob.rowCount) {
          await client.query(
            `INSERT INTO crop_reporting.jobs
               (id, case_id, kind, attempt_id, payload, state)
             VALUES ($1, $2, 'referral', $3, $4::jsonb, 'queued')`,
            [
              randomUUID(),
              caseId,
              randomUUID(),
              JSON.stringify({
                caseId,
                farmerId: caseRes.rows[0].farmer_id,
                woredaId: caseRes.rows[0].woreda_id,
                reason: 'clearer_photo_submitted',
              }),
            ],
          );
        }
      }

      const updated = await client.query<CaseRow>(
        `${CASE_SELECT} AND c.id = $1`,
        [caseId],
      );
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
      public_id: string | null;
      secure_url: string | null;
      mime: string;
    }>(
      `SELECT p.id, p.case_id, c.farmer_id, c.woreda_id,
              p.public_id, p.secure_url, p.mime
       FROM crop_reporting.photos p
       JOIN crop_reporting.cases c ON c.id = p.case_id
       WHERE p.case_id = $1 AND p.id = $2 AND c.deleted_at IS NULL`,
      [caseId, photoId],
    );
    if (!rows.length) throw new NotFoundError();
    const r = rows[0];
    return {
      id: r.id,
      caseId: r.case_id,
      farmerId: r.farmer_id,
      woredaId: r.woreda_id,
      publicId: r.public_id,
      secureUrl: r.secure_url,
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
        `${CASE_SELECT} AND c.id = $1 AND c.farmer_id = $2 FOR UPDATE OF c`,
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

      const updated = await client.query<CaseRow>(
        `${CASE_SELECT} AND c.id = $1`,
        [caseId],
      );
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

  async getReferralTarget(
    caseId: string,
    farmerId: string,
  ): Promise<{
    caseId: string;
    farmerId: string;
    woredaId: string;
    reason: string;
  }> {
    const res = await this.pool.query<{
      farmer_id: string;
      woreda_id: string;
      reason: string | null;
    }>(
      `SELECT c.farmer_id, c.woreda_id,
              (
                SELECT j.payload->>'reason'
                FROM crop_reporting.jobs j
                WHERE j.case_id = c.id AND j.kind = 'referral'
                ORDER BY j.next_at DESC
                LIMIT 1
              ) AS reason
       FROM crop_reporting.cases c
       WHERE c.id = $1 AND c.farmer_id = $2`,
      [caseId, farmerId],
    );
    if (!res.rowCount) throw new NotFoundError();
    const reason = (res.rows[0].reason ?? 'farmer_requested').trim();
    return {
      caseId,
      farmerId: res.rows[0].farmer_id,
      woredaId: res.rows[0].woreda_id,
      reason: reason.slice(0, 200) || 'farmer_requested',
    };
  }

  /** Expert-review accepted the case. Clear the retry flag without regressing an answer. */
  async markReferralAccepted(
    caseId: string,
    farmerId: string,
    idempotencyKey: string,
  ): Promise<CaseDto> {
    const route = `POST:/cases/${caseId}/refer`;
    return withTransaction(this.pool, async (client) => {
      await client.query(
        `UPDATE crop_reporting.cases
         SET status = CASE WHEN status = 'answered' THEN status ELSE 'referred' END,
             referral_pending = false,
             referred_at = COALESCE(referred_at, now())
         WHERE id = $1 AND farmer_id = $2`,
        [caseId, farmerId],
      );
      await client.query(
        `UPDATE crop_reporting.jobs
         SET state = 'completed'
         WHERE case_id = $1 AND kind = 'referral' AND state IN ('queued', 'leased')`,
        [caseId],
      );
      const updated = await client.query<CaseRow>(
        `${CASE_SELECT} AND c.id = $1`,
        [caseId],
      );
      if (!updated.rowCount) throw new NotFoundError();
      const dto = mapCaseRow(updated.rows[0]);
      await client.query(
        `UPDATE crop_reporting.mutation_keys
         SET response = $4::jsonb, state = 'completed'
         WHERE actor_id = $1 AND route = $2 AND key = $3`,
        [farmerId, route, idempotencyKey, JSON.stringify(dto)],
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

      const caseRes = await client.query<{
        id: string;
        farmer_id: string;
        deleted_at: Date | null;
      }>(
        'SELECT id, farmer_id, deleted_at FROM crop_reporting.cases WHERE id = $1 FOR UPDATE',
        [event.caseId],
      );
      if (
        !caseRes.rowCount ||
        caseRes.rows[0].farmer_id !== event.recipientId
      ) {
        throw new NotFoundError();
      }
      if (caseRes.rows[0].deleted_at) {
        // CR-007: farmer deleted the report before this reply was projected.
        // Record the event as processed and drop the projection.
        await client.query(
          'INSERT INTO crop_reporting.processed_events (event_id) VALUES ($1)',
          [event.eventId],
        );
        return;
      }

      // CR-006: asking for a clearer photo is not a final answer. The case
      // waits on the farmer in photo_requested until a replacement photo
      // is uploaded (see attachPhotoAndQueueAssessment).
      await client.query(
        `UPDATE crop_reporting.cases
         SET status = $3,
             referral_pending = false,
             reply_snapshot = $2::jsonb
         WHERE id = $1`,
        [
          event.caseId,
          JSON.stringify(reply),
          reply.action === 'request_clearer_photo'
            ? 'photo_requested'
            : 'answered',
        ],
      );

      await client.query(
        'INSERT INTO crop_reporting.processed_events (event_id) VALUES ($1)',
        [event.eventId],
      );
    });
  }

  async claimAssessmentJobs(
    limit = 5,
    caseId?: string,
  ): Promise<
    Array<{
      id: string;
      attemptId: string;
      caseId: string;
      photoId: string;
      cropId: string;
    }>
  > {
    return withTransaction(this.pool, async (client) => {
      const params: unknown[] = [Math.min(Math.max(limit, 1), 20)];
      const caseFilter = caseId ? 'AND j.case_id = $2' : '';
      if (caseId) params.push(caseId);

      const { rows } = await client.query<{
        id: string;
        attempt_id: string;
        case_id: string;
        payload: {
          attemptId: string;
          caseId: string;
          photoId: string;
          cropId: string;
        };
      }>(
        `WITH due AS (
           SELECT j.id
           FROM crop_reporting.jobs j
           WHERE j.kind = 'assessment'
             AND (
               (j.state = 'queued' AND j.next_at <= now())
               OR (j.state = 'leased' AND j.lease_until < now())
             )
             ${caseFilter}
           ORDER BY j.next_at ASC
           LIMIT $1
           FOR UPDATE OF j SKIP LOCKED
         )
         UPDATE crop_reporting.jobs j
         SET state = 'leased',
             lease_until = now() + interval '60 seconds'
         FROM due
         WHERE j.id = due.id
         RETURNING j.id, j.attempt_id, j.case_id, j.payload`,
        params,
      );

      return rows.map((r) => ({
        id: r.id,
        attemptId: r.payload?.attemptId ?? r.attempt_id,
        caseId: r.payload?.caseId ?? r.case_id,
        photoId: r.payload.photoId,
        cropId: r.payload.cropId,
      }));
    });
  }

  async requeueAssessmentJob(jobId: string, errorCode: string): Promise<void> {
    await this.pool.query(
      `UPDATE crop_reporting.jobs
       SET state = 'queued',
           attempts = attempts + 1,
           lease_until = NULL,
           last_error_code = $2,
           next_at = now() + (LEAST(60, 5 * POWER(2, LEAST(attempts, 4))) * interval '1 second')
       WHERE id = $1`,
      [jobId, errorCode],
    );
  }

  async completeAssessmentJob(
    jobId: string,
    caseId: string,
    assessment: AssessmentDto,
  ): Promise<{
    shouldRefer: boolean;
    referralTarget: {
      caseId: string;
      farmerId: string;
      woredaId: string;
      reason: string;
    } | null;
  }> {
    return withTransaction(this.pool, async (client) => {
      await client.query(
        `UPDATE crop_reporting.jobs
         SET state = 'completed',
             lease_until = NULL,
             last_error_code = NULL
         WHERE id = $1`,
        [jobId],
      );

      const caseRes = await client.query<{
        status: string;
        referral_pending: boolean;
        farmer_id: string;
        woreda_id: string;
        deleted_at: Date | null;
      }>(
        `SELECT status, referral_pending, farmer_id, woreda_id, deleted_at
         FROM crop_reporting.cases
         WHERE id = $1
         FOR UPDATE`,
        [caseId],
      );
      if (!caseRes.rowCount || caseRes.rows[0].deleted_at) {
        // CR-007: deleted while assessment was in flight; never refer it.
        return { shouldRefer: false, referralTarget: null };
      }

      const row = caseRes.rows[0];
      // referral_pending covers a clearer-photo resubmission (CR-006):
      // its re-referral is already queued, so a confident assessment must
      // not move the case to assessed or queue a second referral.
      const alreadyReferredOrAnswered =
        row.status === 'referred' ||
        row.status === 'answered' ||
        row.referral_pending;

      if (assessment.outcome === 'successful') {
        await client.query(
          `UPDATE crop_reporting.cases
           SET assessment_snapshot = $2::jsonb,
               status = CASE WHEN status IN ('referred', 'answered') OR referral_pending THEN status ELSE 'assessed' END
           WHERE id = $1`,
          [caseId, JSON.stringify(assessment)],
        );
        return { shouldRefer: false, referralTarget: null };
      }

      await client.query(
        `UPDATE crop_reporting.cases
         SET assessment_snapshot = $2::jsonb,
             referral_pending = CASE WHEN status IN ('referred', 'answered') OR referral_pending THEN referral_pending ELSE true END
         WHERE id = $1`,
        [caseId, JSON.stringify(assessment)],
      );

      if (alreadyReferredOrAnswered) {
        return { shouldRefer: false, referralTarget: null };
      }

      const reason = `ai_${assessment.outcome}`;
      const existingRefJob = await client.query(
        `SELECT 1 FROM crop_reporting.jobs
         WHERE case_id = $1 AND kind = 'referral' AND state IN ('queued', 'leased', 'completed')`,
        [caseId],
      );
      if (!existingRefJob.rowCount) {
        await client.query(
          `INSERT INTO crop_reporting.jobs
             (id, case_id, kind, attempt_id, payload, state)
           VALUES ($1, $2, 'referral', $3, $4::jsonb, 'queued')`,
          [
            randomUUID(),
            caseId,
            randomUUID(),
            JSON.stringify({
              caseId,
              farmerId: row.farmer_id,
              woredaId: row.woreda_id,
              reason,
            }),
          ],
        );
      }

      return {
        shouldRefer: true,
        referralTarget: {
          caseId,
          farmerId: row.farmer_id,
          woredaId: row.woreda_id,
          reason,
        },
      };
    });
  }

  async markAutoReferralAccepted(caseId: string): Promise<void> {
    await withTransaction(this.pool, async (client) => {
      await client.query(
        `UPDATE crop_reporting.cases
         SET status = CASE WHEN status = 'answered' THEN status ELSE 'referred' END,
             referral_pending = false,
             referred_at = COALESCE(referred_at, now())
         WHERE id = $1`,
        [caseId],
      );
      await client.query(
        `UPDATE crop_reporting.jobs
         SET state = 'completed'
         WHERE case_id = $1 AND kind = 'referral' AND state IN ('queued', 'leased')`,
        [caseId],
      );
    });
  }

  async claimReferralJobs(limit = 5): Promise<
    Array<{
      id: string;
      caseId: string;
      farmerId: string;
      woredaId: string;
      reason: string;
    }>
  > {
    return withTransaction(this.pool, async (client) => {
      const { rows } = await client.query<{
        id: string;
        case_id: string;
        payload: {
          caseId?: string;
          farmerId: string;
          woredaId: string;
          reason?: string;
        };
      }>(
        `WITH due AS (
           SELECT j.id
           FROM crop_reporting.jobs j
           WHERE j.kind = 'referral'
             AND (
               (j.state = 'queued' AND j.next_at <= now())
               OR (j.state = 'leased' AND j.lease_until < now())
             )
           ORDER BY j.next_at ASC
           LIMIT $1
           FOR UPDATE OF j SKIP LOCKED
         )
         UPDATE crop_reporting.jobs j
         SET state = 'leased',
             lease_until = now() + interval '60 seconds'
         FROM due
         WHERE j.id = due.id
         RETURNING j.id, j.case_id, j.payload`,
        [Math.min(Math.max(limit, 1), 20)],
      );

      return rows.map((r) => ({
        id: r.id,
        caseId: r.payload?.caseId ?? r.case_id,
        farmerId: r.payload.farmerId,
        woredaId: r.payload.woredaId,
        reason: (r.payload.reason ?? 'farmer_requested').trim().slice(0, 200),
      }));
    });
  }

  async requeueReferralJob(jobId: string, errorCode: string): Promise<void> {
    await this.pool.query(
      `UPDATE crop_reporting.jobs
       SET state = 'queued',
           attempts = attempts + 1,
           lease_until = NULL,
           last_error_code = $2,
           next_at = now() + (LEAST(60, 5 * POWER(2, LEAST(attempts, 4))) * interval '1 second')
       WHERE id = $1`,
      [jobId, errorCode],
    );
  }
}
