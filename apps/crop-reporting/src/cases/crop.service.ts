import {
  Inject,
  Injectable,
  Logger,
  Optional,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import {
  AuthUser,
  ConflictError,
  DependencyUnavailableError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '@app/common';
import { CropRepository } from './crop.repository';
import {
  AssessmentDto,
  AssignedLocationsDto,
  CaseDto,
  CaseInputDto,
  CasePageDto,
  LookupPageDto,
  ReplyDto,
  UpdateCaseDto,
  WorkerRepliedDto,
} from './dto/crop.dto';
import { CloudinaryPhotoStorage } from './adapters/cloudinary-photo-storage';
import {
  PHOTO_STORAGE,
  photoPublicId,
  validatePhotoBuffer,
  type PhotoStorage,
} from './photo-storage';

export const IDENTITY_CLIENT = Symbol('IDENTITY_CLIENT');
export const REPLY_CLIENT = Symbol('REPLY_CLIENT');
export const REVIEW_CLIENT = Symbol('REVIEW_CLIENT');
export const AI_CLIENT = Symbol('AI_CLIENT');

export interface AssessmentDispatchPayload {
  attemptId: string;
  caseId: string;
  photoId: string;
  cropId: string;
}

export interface AiClient {
  assess(payload: AssessmentDispatchPayload): Promise<AssessmentDto>;
}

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

export interface ReferralState {
  exists: boolean;
  status: 'open' | 'answered' | 'cancelled' | null;
  opened: boolean;
}

export interface ReviewClient {
  createReferral(body: ReviewReferral): Promise<{ id: string; caseId: string }>;
  /** CR-007: has a worker opened (or answered) the referral for this case? */
  getReferralState(caseId: string): Promise<ReferralState>;
  /**
   * CR-007: cancel the referral if no worker has opened it. Resolves when
   * there is no referral or it is cancelled; throws ConflictError when a
   * worker already opened or answered it.
   */
  cancelReferral(caseId: string): Promise<void>;
}

@Injectable()
export class HttpIdentityClient implements IdentityClient {
  private static readonly cacheTtlMs = 30_000;
  private static readonly maxEntries = 2000;
  private readonly cache = new Map<
    string,
    { value: IdentityInfo; expiresAt: number }
  >();

  constructor(private readonly config: ConfigService) {}

  async getUser(userId: string): Promise<IdentityInfo> {
    const now = Date.now();
    const cached = this.cache.get(userId);
    if (cached && cached.expiresAt > now) {
      return cached.value;
    }

    const baseUrl = this.config.get<string>(
      'AUTH_URL',
      'http://127.0.0.1:3001/v1',
    );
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
    if (res.status === 404) {
      this.cache.delete(userId);
      throw new NotFoundError();
    }
    if (!res.ok) throw new DependencyUnavailableError();

    const value = (await res.json()) as IdentityInfo;
    if (this.cache.size >= HttpIdentityClient.maxEntries) {
      const [oldestKey] = this.cache.keys();
      if (oldestKey) this.cache.delete(oldestKey);
    }
    this.cache.set(userId, {
      value,
      expiresAt: now + HttpIdentityClient.cacheTtlMs,
    });
    return value;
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
export class HttpAiClient implements AiClient {
  constructor(private readonly config: ConfigService) {}

  async assess(payload: AssessmentDispatchPayload): Promise<AssessmentDto> {
    const baseUrl = this.config
      .get<string>('AI_URL', 'http://127.0.0.1:3003/v1')
      .replace(/\/+$/, '');
    const token = serviceTokenFor('crop-reporting', this.config);
    const aiTimeout = Number(this.config.get<string>('AI_TIMEOUT_MS', '30000'));
    const httpTimeout = Number.isFinite(aiTimeout)
      ? Math.max(aiTimeout + 10000, 40000)
      : 40000;

    let res: Response;
    try {
      res = await fetch(`${baseUrl}/internal/assessments`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-service-token': token,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(httpTimeout),
      });
    } catch {
      throw new DependencyUnavailableError();
    }
    if (res.status === 404) throw new NotFoundError();
    if (!res.ok) throw new DependencyUnavailableError();
    return (await res.json()) as AssessmentDto;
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

  private baseUrl(): string {
    return this.config
      .get<string>('REVIEW_URL', 'http://127.0.0.1:3004/v1')
      .replace(/\/+$/, '');
  }

  async getReferralState(caseId: string): Promise<ReferralState> {
    const token = serviceTokenFor('crop-reporting', this.config);
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl()}/internal/referrals/case/${caseId}`, {
        headers: { 'x-service-token': token },
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      throw new DependencyUnavailableError();
    }
    if (!res.ok) throw new DependencyUnavailableError();
    return (await res.json()) as ReferralState;
  }

  async cancelReferral(caseId: string): Promise<void> {
    const token = serviceTokenFor('crop-reporting', this.config);
    let res: Response;
    try {
      res = await fetch(
        `${this.baseUrl()}/internal/referrals/case/${caseId}/cancel`,
        {
          method: 'POST',
          headers: { 'x-service-token': token },
          signal: AbortSignal.timeout(5000),
        },
      );
    } catch {
      throw new DependencyUnavailableError();
    }
    if (res.status === 409) {
      throw new ConflictError(
        'An extension worker has already opened this report, so it can no longer be changed or deleted.',
      );
    }
    if (!res.ok) throw new DependencyUnavailableError();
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
export class CropService implements OnModuleInit, OnModuleDestroy {
  private static readonly cropsCacheTtlMs = 300_000;
  private static readonly assignedCacheTtlMs = 30_000;
  private readonly logger = new Logger(CropService.name);
  private readonly photoStorage: PhotoStorage;
  private readonly cropsCache = new Map<
    string,
    { value: LookupPageDto; expiresAt: number }
  >();
  private readonly assignedLocationsCache = new Map<
    string,
    { value: AssignedLocationsDto; expiresAt: number }
  >();
  private pollTimer?: NodeJS.Timeout;
  private polling = false;

  constructor(
    private readonly repo: CropRepository,
    config: ConfigService,
    @Optional()
    @Inject(IDENTITY_CLIENT)
    private readonly identity?: IdentityClient,
    @Optional() @Inject(REPLY_CLIENT) private readonly replies?: ReplyClient,
    @Optional() @Inject(REVIEW_CLIENT) private readonly review?: ReviewClient,
    @Optional() @Inject(AI_CLIENT) private readonly ai?: AiClient,
    @Optional()
    @Inject(PHOTO_STORAGE)
    photoStorage?: PhotoStorage,
  ) {
    this.photoStorage = photoStorage ?? new CloudinaryPhotoStorage(config);
  }

  onModuleInit(): void {
    if ((!this.ai && !this.review) || process.env.NODE_ENV === 'test') return;
    this.pollTimer = setInterval(() => {
      void this.runBackgroundPoll();
    }, 3000);
    this.pollTimer.unref();
    void this.runBackgroundPoll();
  }

  private async runBackgroundPoll(): Promise<void> {
    if (this.polling) return;
    this.polling = true;
    try {
      await this.processPendingAssessments();
      await this.processPendingReferrals();
    } finally {
      this.polling = false;
    }
  }

  async processPendingReferrals(): Promise<void> {
    if (!this.review) return;
    let jobs: Awaited<ReturnType<CropRepository['claimReferralJobs']>>;
    try {
      jobs = await this.repo.claimReferralJobs(5);
    } catch {
      return;
    }
    for (const job of jobs) {
      try {
        await this.review.createReferral({
          caseId: job.caseId,
          farmerId: job.farmerId,
          woredaId: job.woredaId,
          reason: job.reason || 'farmer_requested',
        });
        await this.repo.markAutoReferralAccepted(job.caseId);
      } catch {
        await this.repo
          .requeueReferralJob(job.id, 'REVIEW_UNAVAILABLE')
          .catch(() => undefined);
      }
    }
  }

  onModuleDestroy(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = undefined;
    }
  }

  listAdminAreas(cursor?: string, limit?: number): Promise<LookupPageDto> {
    return this.repo.listAdminAreas(cursor, limit);
  }

  async listCrops(cursor?: string, limit?: number): Promise<LookupPageDto> {
    const key = `${cursor ?? ''}:${limit ?? 20}`;
    const now = Date.now();
    const cached = this.cropsCache.get(key);
    if (cached && cached.expiresAt > now) {
      return cached.value;
    }
    const page = await this.repo.listCrops(cursor, limit);
    if (this.cropsCache.size >= 50) {
      this.cropsCache.clear();
    }
    this.cropsCache.set(key, {
      value: page,
      expiresAt: now + CropService.cropsCacheTtlMs,
    });
    return page;
  }

  async getAssignedLocations(user: AuthUser): Promise<AssignedLocationsDto> {
    if (!this.identity) return { items: [] };
    const info = await this.identity.getUser(user.id);
    const cacheKey = `${user.id}:${[...info.woredaIds].sort().join(',')}`;
    const now = Date.now();
    const cached = this.assignedLocationsCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.value;
    }
    const items = await this.repo.listAssignedLocations(info.woredaIds);
    const dto: AssignedLocationsDto = { items };
    if (this.assignedLocationsCache.size >= 1000) {
      const [oldest] = this.assignedLocationsCache.keys();
      if (oldest) this.assignedLocationsCache.delete(oldest);
    }
    this.assignedLocationsCache.set(cacheKey, {
      value: dto,
      expiresAt: now + CropService.assignedCacheTtlMs,
    });
    return dto;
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
    await this.assertEditable(caseId, user.id);
    return this.repo.updateCase(caseId, user.id, patch);
  }

  /**
   * CR-007 edit/delete rule: the farmer may change or delete a report only
   * before an extension worker opens its referral (and never after a reply).
   * The case row check is local; the opened check is authoritative in
   * expert-review. A worker opening the referral in the small window
   * between this check and the write will simply see the edited symptoms;
   * delete is stricter because cancelReferral is atomic in expert-review.
   */
  private async assertEditable(
    caseId: string,
    farmerId: string,
  ): Promise<void> {
    const existing = await this.repo.getCaseForFarmer(caseId, farmerId);
    if (existing.status === 'answered' || existing.workerReply) {
      throw new ConflictError(
        'An extension worker has already replied to this report, so it can no longer be changed or deleted.',
      );
    }
    if (this.review && existing.status === 'referred') {
      const state = await this.review.getReferralState(caseId);
      if (state.opened || state.status === 'answered') {
        throw new ConflictError(
          'An extension worker has already opened this report, so it can no longer be changed or deleted.',
        );
      }
    }
  }

  /**
   * CR-007: delete the farmer's report. The referral is cancelled in
   * expert-review first (atomic there: 409 if a worker opened it, which
   * aborts the delete); only then is the case soft-deleted locally, its
   * queued jobs failed and its photo assets removed best-effort. Retrying
   * after a partial failure is safe: cancelling an already-cancelled or
   * missing referral succeeds.
   */
  async deleteCase(caseId: string, user: AuthUser): Promise<void> {
    await this.assertEditable(caseId, user.id);
    if (this.review) {
      await this.review.cancelReferral(caseId);
    }
    const { photoPublicIds } = await this.repo.deleteCase(caseId, user.id);
    for (const publicId of photoPublicIds) {
      await this.deletePhotoQuietly(publicId);
    }
  }

  listCases(
    user: AuthUser,
    cursor?: string,
    limit?: number,
  ): Promise<CasePageDto> {
    return this.repo.listCasesForFarmer(user.id, cursor, limit);
  }

  async getCase(caseId: string, user: AuthUser): Promise<CaseDto> {
    const existing = await this.repo.getCaseForFarmer(caseId, user.id);
    if (
      this.ai &&
      existing.status === 'submitted' &&
      existing.photoId &&
      !existing.assessment
    ) {
      await this.processPendingAssessments(caseId);
      return this.repo.getCaseForFarmer(caseId, user.id);
    }
    return existing;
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
    const key = idempotencyKey.trim();

    // Replay/conflict/ownership are settled before anything is uploaded,
    // so a retried request never creates a second Cloudinary asset.
    const replay = await this.repo.checkPhotoUpload(
      caseId,
      user.id,
      key,
      validated.sha256,
    );
    if (replay) return replay;

    const photoId = randomUUID();
    const publicId = photoPublicId(caseId, photoId);
    const stored = await this.photoStorage.upload(publicId, buffer);

    let updated: CaseDto;
    try {
      updated = await this.repo.attachPhotoAndQueueAssessment(
        caseId,
        user.id,
        key,
        photoId,
        stored,
        validated,
      );
    } catch (err) {
      // No orphan assets: if the DB attach fails (conflict, not yours,
      // constraint), remove the just-uploaded photo again.
      await this.deletePhotoQuietly(stored.publicId);
      throw err;
    }
    if (!updated.photoIds.includes(photoId)) {
      // A concurrent identical request won the race and this response is
      // its replay; our upload is unreferenced, so remove it. (CR-013:
      // photoId is the newest photo, so membership in photoIds is the
      // check, not equality with photoId.)
      await this.deletePhotoQuietly(stored.publicId);
      return updated;
    }
    if (this.ai && !updated.assessment) {
      void this.processPendingAssessments(caseId);
    }
    if (updated.referralPending) {
      // Clearer-photo resubmission (CR-006) queues a re-referral in the
      // same transaction; deliver it now, the poller retries if down.
      void this.processPendingReferrals();
    }
    return updated;
  }

  private async deletePhotoQuietly(publicId: string): Promise<void> {
    try {
      await this.photoStorage.delete(publicId);
    } catch {
      // Best effort only; the original error/result must not be masked.
      this.logger.warn('Failed to delete unattached crop photo asset.');
    }
  }

  private async downloadPhoto(secureUrl: string | null): Promise<Buffer> {
    if (!secureUrl) throw new NotFoundError();
    return this.photoStorage.download(secureUrl);
  }

  async processPendingAssessments(caseId?: string): Promise<number> {
    if (!this.ai) return 0;
    let processed = 0;
    try {
      const jobs = await this.repo.claimAssessmentJobs(5, caseId);
      await Promise.allSettled(
        jobs.map(async (job) => {
          try {
            const assessment = await this.ai!.assess({
              attemptId: job.attemptId,
              caseId: job.caseId,
              photoId: job.photoId,
              cropId: job.cropId,
            });
            const outcome = await this.repo.completeAssessmentJob(
              job.id,
              job.caseId,
              assessment,
            );
            if (outcome.shouldRefer && outcome.referralTarget && this.review) {
              try {
                await this.review.createReferral(outcome.referralTarget);
                await this.repo.markAutoReferralAccepted(job.caseId);
              } catch {
                // Keep referralPending=true so queued referral job retries.
              }
            }
            processed++;
          } catch (err) {
            if (err instanceof NotFoundError) {
              await this.repo.completeAssessmentJob(job.id, job.caseId, {
                outcome: 'failed',
                label: null,
                confidence: null,
                reason: 'Photo unavailable for assessment.',
              });
              processed++;
            } else {
              await this.repo.requeueAssessmentJob(job.id, 'AI_UNAVAILABLE');
            }
          }
        }),
      );
    } catch {
      // Avoid crashing background poll on transient DB errors.
    }
    return processed;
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
    const buffer = await this.downloadPhoto(meta.secureUrl);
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
        if (
          info.role === 'extension_worker' &&
          !info.woredaIds.includes(meta.woredaId)
        ) {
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
    const buffer = await this.downloadPhoto(meta.secureUrl);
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
