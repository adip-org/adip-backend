import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { AuthUser, ConflictError, NotFoundError } from '@app/common';
import {
  CROP_CASE_ADAPTER,
  type CropCaseAdapter,
} from './adapters/crop-case.adapter';
import {
  IDENTITY_ADAPTER,
  type IdentityAdapter,
} from './adapters/identity.adapter';
import {
  CaseViewDto,
  ReferralDto,
  ReferralPageDto,
  ReferralQueryDto,
  ReplyDto,
  ReplyInputDto,
} from './dto/worker.dto';
import { OutboxDispatcher } from './outbox.dispatcher';
import {
  ReferralRecord,
  StoredMutation,
  WorkerRepository,
  replyRoute,
} from './worker.repository';

export type ReplyDecision =
  | { kind: 'store' }
  | { kind: 'replay'; reply: ReplyDto }
  | { kind: 'conflict' };

export function decideReply(input: {
  hasReply: boolean;
  stored: StoredMutation | null;
  requestHash: string;
}): ReplyDecision {
  if (input.stored) {
    if (input.stored.hash !== input.requestHash || !input.stored.response) {
      return { kind: 'conflict' };
    }
    return { kind: 'replay', reply: input.stored.response };
  }
  if (input.hasReply) return { kind: 'conflict' };
  return { kind: 'store' };
}

export function replyRequestHash(body: ReplyInputDto): string {
  return createHash('sha256')
    .update(JSON.stringify({ action: body.action, message: body.message }))
    .digest('hex');
}

@Injectable()
export class WorkerService {
  constructor(
    private readonly repo: WorkerRepository,
    @Inject(IDENTITY_ADAPTER) private readonly identity: IdentityAdapter,
    @Inject(CROP_CASE_ADAPTER) private readonly crop: CropCaseAdapter,
    private readonly outbox: OutboxDispatcher,
  ) {}

  async list(
    user: AuthUser,
    query: ReferralQueryDto,
  ): Promise<ReferralPageDto> {
    const info = await this.identity.getUser(user.id);
    const page = await this.repo.list(
      info.woredaIds,
      query.cursor,
      query.limit ?? 20,
    );
    const items: ReferralDto[] = [];
    for (const row of page.rows) {
      try {
        items.push(await this.hydrate(user.id, row));
      } catch (err) {
        // A case removed from crop reporting must not empty the whole queue.
        if (!(err instanceof NotFoundError)) throw err;
      }
    }
    return { items, nextCursor: page.nextCursor };
  }

  async getOne(user: AuthUser, referralId: string): Promise<ReferralDto> {
    const info = await this.identity.getUser(user.id);
    const row = await this.repo.getById(referralId);
    if (!row || !info.woredaIds.includes(row.woredaId))
      throw new NotFoundError();
    return this.hydrate(user.id, row);
  }

  async getInternalReply(replyId: string): Promise<ReplyDto> {
    const reply = await this.repo.getReplyById(replyId);
    if (!reply) throw new NotFoundError();
    return reply;
  }

  async reply(
    user: AuthUser,
    referralId: string,
    idempotencyKey: string,
    body: ReplyInputDto,
  ): Promise<ReplyDto> {
    const info = await this.identity.getUser(user.id);
    const row = await this.repo.getById(referralId);
    if (!row || !info.woredaIds.includes(row.woredaId))
      throw new NotFoundError();
    const requestHash = replyRequestHash(body);
    const stored = await this.repo.getMutation(
      user.id,
      replyRoute(referralId),
      idempotencyKey,
    );
    const decision = decideReply({
      hasReply: row.status === 'answered' && row.reply !== null,
      stored,
      requestHash,
    });
    if (decision.kind === 'replay') {
      await this.tryDeliver(decision.reply.id);
      return decision.reply;
    }
    if (decision.kind === 'conflict') throw new ConflictError();
    const reply = await this.repo.commitReply({
      referralId,
      workerId: user.id,
      woredaIds: info.woredaIds,
      idempotencyKey,
      requestHash,
      action: body.action,
      message: body.message,
    });
    await this.tryDeliver(reply.id);
    return reply;
  }

  private async tryDeliver(replyId: string): Promise<void> {
    try {
      await this.outbox.deliverReply(replyId);
    } catch {
      // The reply is already stored. The dispatcher retries later.
    }
  }

  private async hydrate(
    actorId: string,
    row: ReferralRecord,
  ): Promise<ReferralDto> {
    const cropCase = await this.crop.getCase(row.caseId, actorId);
    return {
      id: row.id,
      caseId: row.caseId,
      woredaId: row.woredaId,
      reason: row.reason,
      createdAt: row.createdAt.toISOString(),
      case: withLocalReply(cropCase, row),
    };
  }
}

function withLocalReply(
  cropCase: CaseViewDto,
  row: ReferralRecord,
): CaseViewDto {
  if (!row.reply) return cropCase;
  if (row.status !== 'answered') {
    // Reopened after a clearer photo (CR-006): the earlier reply is
    // history, the case is waiting on the worker again.
    return { ...cropCase, workerReply: row.reply };
  }
  return {
    ...cropCase,
    status:
      row.reply.action === 'request_clearer_photo'
        ? 'photo_requested'
        : 'answered',
    referralPending: false,
    workerReply: row.reply,
  };
}
