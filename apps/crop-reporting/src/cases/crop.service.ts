import { Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import {
  AuthUser,
  DependencyUnavailableError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '@app/common';
import { CropRepository } from './crop.repository';
import {
  AssignedLocationsDto,
  CaseDto,
  CaseInputDto,
  CasePageDto,
  LookupPageDto,
  ReplyDto,
  UpdateCaseDto,
  WorkerRepliedDto,
} from './dto/crop.dto';
import {
  readPhotoFile,
  validatePhotoBuffer,
  writePhotoAtomic,
} from './photo-storage';

export const IDENTITY_CLIENT = Symbol('IDENTITY_CLIENT');
export const REPLY_CLIENT = Symbol('REPLY_CLIENT');
export const REVIEW_CLIENT = Symbol('REVIEW_CLIENT');

export interface IdentityInfo {
  id: string;
  role: 'farmer' | 'extension_worker';
  woredaIds: string[];
}

export interface IdentityClient {
  getUser(userId: string): Promise<IdentityInfo>;
}

export interface ReplyClient {
  getReply(replyId: string): Promise<ReplyDto>;
}

export interface ReviewReferral {
  caseId: string;
  farmerId: string;
  woredaId: string;
  reason: string;
}

export interface ReviewClient {
  createReferral(body: ReviewReferral): Promise<{ id: string; caseId: string }>;
}

@Injectable()
export class HttpIdentityClient implements IdentityClient {
  constructor(private readonly config: ConfigService) {}

  async getUser(userId: string): Promise<IdentityInfo> {
    const baseUrl = this.config.get<string>('AUTH_URL', 'http://127.0.0.1:3001/v1');
    const token = serviceTokenFor('crop-reporting', this.config);
    let res: Response;
    try {
      res = await fetch(`${baseUrl}/internal/users/${userId}`, {
        headers: { 'x-service-token': token },
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      throw new DependencyUnavailableError();
    }
    if (res.status === 404) throw new NotFoundError();
    if (!res.ok) throw new DependencyUnavailableError();
    return (await res.json()) as IdentityInfo;
  }
}

@Injectable()
export class HttpReplyClient implements ReplyClient {
  constructor(private readonly config: ConfigService) {}

  async getReply(replyId: string): Promise<ReplyDto> {
    const baseUrl = this.config.get<string>(
      'REVIEW_URL',
      'http://127.0.0.1:3004/v1',
    );
    const token = serviceTokenFor('crop-reporting', this.config);
    let res: Response;
    try {
      res = await fetch(`${baseUrl}/internal/replies/${replyId}`, {
        headers: { 'x-service-token': token },
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      throw new DependencyUnavailableError();
    }
    if (res.status === 404) throw new NotFoundError();
    if (!res.ok) throw new DependencyUnavailableError();
    return (await res.json()) as ReplyDto;
  }
}

@Injectable()
export class HttpReviewClient implements ReviewClient {
  constructor(private readonly config: ConfigService) {}

  async createReferral(
    body: ReviewReferral,
  ): Promise<{ id: string; caseId: string }> {
    const baseUrl = this.config.get<string>(
      'REVIEW_URL',
      'http://127.0.0.1:3004/v1',
    );
    const token = serviceTokenFor('crop-reporting', this.config);
    let res: Response;
    try {
      res = await fetch(`${baseUrl}/internal/referrals`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-service-token': token,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      throw new DependencyUnavailableError();
    }
    if (!res.ok) throw new DependencyUnavailableError();
    return (await res.json()) as { id: string; caseId: string };
  }
}

function serviceTokenFor(caller: string, config: ConfigService): string {
  const raw = config.get<string>('INTERNAL_SERVICE_CREDENTIALS', '');
  for (const pair of raw.split(',')) {
    const idx = pair.indexOf(':');
    if (idx > 0 && pair.slice(0, idx).trim() === caller) {
      return pair.slice(idx + 1).trim();
    }
  }
  return '';
}

@Injectable()
export class CropService {
  private readonly storageDir: string;

  constructor(
    private readonly repo: CropRepository,
    config: ConfigService,
    @Optional() @Inject(IDENTITY_CLIENT) private readonly identity?: IdentityClient,
    @Optional() @Inject(REPLY_CLIENT) private readonly replies?: ReplyClient,
    @Optional() @Inject(REVIEW_CLIENT) private readonly review?: ReviewClient,
  ) {
    this.storageDir = config.get<string>('PHOTO_STORAGE_DIR', './data/photos');
  }

  listAdminAreas(cursor?: string, limit?: number): Promise<LookupPageDto> {
    return this.repo.listAdminAreas(cursor, limit);
  }

  listCrops(cursor?: string, limit?: number): Promise<LookupPageDto> {
    return this.repo.listCrops(cursor, limit);
  }

  async getAssignedLocations(user: AuthUser): Promise<AssignedLocationsDto> {
    if (!this.identity) return { items: [] };
    const info = await this.identity.getUser(user.id);
    const items = await this.repo.listAssignedLocations(info.woredaIds);
    return { items };
  }

  async createCase(
    user: AuthUser,
    input: CaseInputDto,
    idempotencyKey?: string,
  ): Promise<CaseDto> {
    if (this.identity) {
      const info = await this.identity.getUser(user.id);
      if (
        (info.role === 'farmer' || info.woredaIds.length > 0) &&
        !info.woredaIds.includes(input.woredaId)
      ) {
        throw new ForbiddenError('Woreda is not permitted for this account.');
      }
    }
    return this.repo.createCase(
      user.id,
      input.cropId,
      input.woredaId,
      input.symptoms ?? '',
      idempotencyKey?.trim() || undefined,
    );
  }

  async updateCase(
    caseId: string,
    user: AuthUser,
    patch: UpdateCaseDto,
  ): Promise<CaseDto> {
    if (patch.woredaId && this.identity) {
      const info = await this.identity.getUser(user.id);
      if (
        (info.role === 'farmer' || info.woredaIds.length > 0) &&
        !info.woredaIds.includes(patch.woredaId)
      ) {
        throw new ForbiddenError('Woreda is not permitted for this account.');
      }
    }
    return this.repo.updateCase(caseId, user.id, patch);
  }

  listCases(
    user: AuthUser,
    cursor?: string,
    limit?: number,
  ): Promise<CasePageDto> {
    return this.repo.listCasesForFarmer(user.id, cursor, limit);
  }

  getCase(caseId: string, user: AuthUser): Promise<CaseDto> {
    return this.repo.getCaseForFarmer(caseId, user.id);
  }

  async uploadPhoto(
    caseId: string,
    user: AuthUser,
    idempotencyKey: string | undefined,
    buffer: Buffer,
  ): Promise<CaseDto> {
    if (!idempotencyKey?.trim()) {
      throw new ValidationError({
        'Idempotency-Key': ['Idempotency-Key header is required.'],
      });
    }
    const validated = validatePhotoBuffer(buffer);
    const photoId = randomUUID();
    const ext = validated.mime === 'image/png' ? 'png' : 'jpg';
    const storageKey = `${caseId}-${photoId}.${ext}`;

    await writePhotoAtomic(this.storageDir, storageKey, buffer);
    return this.repo.attachPhotoAndQueueAssessment(
      caseId,
      user.id,
      idempotencyKey.trim(),
      photoId,
      storageKey,
      validated,
    );
  }

  async getPhotoForUser(
    caseId: string,
    photoId: string,
    user: AuthUser,
  ): Promise<{ buffer: Buffer; mime: string }> {
    const meta = await this.repo.getPhotoMeta(caseId, photoId);
    if (user.role === 'farmer') {
      if (meta.farmerId !== user.id) throw new NotFoundError();
    } else if (user.role === 'extension_worker') {
      if (!this.identity) throw new ForbiddenError();
      const info = await this.identity.getUser(user.id);
      if (!info.woredaIds.includes(meta.woredaId)) throw new NotFoundError();
    } else {
      throw new ForbiddenError();
    }
    const buffer = await readPhotoFile(this.storageDir, meta.storageKey);
    return { buffer, mime: meta.mime };
  }

  referCase(
    caseId: string,
    user: AuthUser,
    idempotencyKey: string | undefined,
  ): Promise<CaseDto> {
    if (!idempotencyKey?.trim()) {
      throw new ValidationError({
        'Idempotency-Key': ['Idempotency-Key header is required.'],
      });
    }
    return this.deliverReferral(caseId, user, idempotencyKey.trim());
  }

  /**
   * Store the local referral job first. Expert-review is called after that.
   * If it is down, the case stays referralPending so the queued job can retry.
   */
  private async deliverReferral(
    caseId: string,
    user: AuthUser,
    idempotencyKey: string,
  ): Promise<CaseDto> {
    const saved = await this.repo.requestManualReferral(
      caseId,
      user.id,
      idempotencyKey,
    );
    if (!saved.referralPending || !this.review) return saved;
    try {
      const target = await this.repo.getReferralTarget(caseId, user.id);
      await this.review.createReferral(target);
    } catch {
      return saved;
    }
    return this.repo.markReferralAccepted(caseId, user.id, idempotencyKey);
  }

  async getCaseInternal(caseId: string, actorId: string): Promise<CaseDto> {
    if (!actorId) {
      throw new ValidationError({ actorId: ['actorId is required.'] });
    }
    if (this.identity) {
      const info = await this.identity.getUser(actorId);
      if (info.role === 'farmer') {
        return this.repo.getCaseForFarmer(caseId, actorId);
      }
      return this.repo.getCaseInternal(caseId, info.woredaIds);
    }
    return this.repo.getCaseInternal(caseId);
  }

  async listCasesInternal(opts: {
    actorId: string;
    from?: string;
    to?: string;
    status?: string;
    cursor?: string;
    limit?: number;
  }): Promise<CasePageDto> {
    if (!opts.actorId) {
      throw new ValidationError({ actorId: ['actorId is required.'] });
    }
    if (!this.identity) return { items: [], nextCursor: null };
    const info = await this.identity.getUser(opts.actorId);
    return this.repo.listCasesScoped(info.woredaIds, opts);
  }

  async getPhotoInternal(
    caseId: string,
    photoId: string,
    opts: { actorId?: string; attemptId?: string },
  ): Promise<{ buffer: Buffer; mime: string }> {
    const meta = await this.repo.getPhotoMeta(caseId, photoId);
    if (opts.attemptId) {
      const ok = await this.repo.verifyAttemptAccess(
        opts.attemptId,
        caseId,
        photoId,
      );
      if (!ok) throw new NotFoundError();
    } else if (opts.actorId) {
      if (this.identity) {
        const info = await this.identity.getUser(opts.actorId);
        if (info.role === 'extension_worker' && !info.woredaIds.includes(meta.woredaId)) {
          throw new NotFoundError();
        }
        if (info.role === 'farmer' && meta.farmerId !== opts.actorId) {
          throw new NotFoundError();
        }
      }
    } else {
      throw new ValidationError({
        actorId: ['actorId or attemptId is required.'],
      });
    }
    const buffer = await readPhotoFile(this.storageDir, meta.storageKey);
    return { buffer, mime: meta.mime };
  }

  async handleWorkerReplied(event: WorkerRepliedDto): Promise<void> {
    if (!this.replies) {
      throw new DependencyUnavailableError();
    }
    const reply = await this.replies.getReply(event.replyId);
    if (reply.caseId !== event.caseId) {
      throw new NotFoundError();
    }
    await this.repo.projectWorkerReply(event, reply);
  }
}
