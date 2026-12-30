import { Injectable } from '@nestjs/common';
import { ConflictError, NotFoundError, ValidationError } from '@app/common';
import type { WoredaRef } from '../users/domain/user';
import { UsersRepository } from '../users/users.repository';

export interface PendingWorkerView {
  id: string;
  fullName: string;
  /** E.164. Internal office use only; never logged, never for clients. */
  phone: string;
  requestedWoreda: WoredaRef | null;
  /** ISO timestamp of sign-up. */
  createdAt: string;
}

export interface ApprovalResult {
  id: string;
  status: 'active';
  woredaIds: string[];
}

export interface RejectionResult {
  id: string;
  status: 'rejected';
}

export interface ApproveWorkerInput {
  woredaIds?: string[];
  staffId?: string;
}

/**
 * Worker approval (D8 / CR-011). There is deliberately NO admin role in
 * this slice: the only caller is an office tool presenting the
 * `admin-console` service credential (see the controller). Adding an
 * admin role to the mobile app / every service is a separate decision,
 * specified in docs/features/worker-approval.md.
 */
@Injectable()
export class WorkerApprovalService {
  constructor(private readonly users: UsersRepository) {}

  /** Workers still waiting for a decision, oldest sign-up first. */
  async listPending(): Promise<{ items: PendingWorkerView[] }> {
    const rows = await this.users.listPendingWorkers();
    const names = await this.users.woredaNames(
      rows.flatMap((row) =>
        row.requestedWoredaId ? [row.requestedWoredaId] : [],
      ),
    );
    const byId = new Map(names.map((woreda) => [woreda.id, woreda]));
    return {
      items: rows.map((row) => ({
        id: row.id,
        fullName: row.fullName,
        phone: row.phone,
        requestedWoreda: row.requestedWoredaId
          ? (byId.get(row.requestedWoredaId) ?? null)
          : null,
        createdAt: row.createdAt,
      })),
    };
  }

  /**
   * Approves a pending worker: status becomes active and the chosen
   * woredas (default: the requested one) become their assignments, in
   * one transaction in the repository. Repeating an approval for an
   * already-active worker returns the current assignments unchanged, so
   * a retried request is safe. A rejected/suspended worker is a 409:
   * re-approval after rejection is not part of this slice.
   */
  async approve(
    userId: string,
    input: ApproveWorkerInput,
  ): Promise<ApprovalResult> {
    const woredaIds = input.woredaIds?.length
      ? [...new Set(input.woredaIds)]
      : null;
    if (woredaIds) {
      for (const woredaId of woredaIds) {
        if (!(await this.users.isWoreda(woredaId))) {
          throw new ValidationError({
            woredaIds: ['Choose a woreda.'],
          });
        }
      }
    }
    const outcome = await this.users.approveWorker(
      userId,
      woredaIds,
      input.staffId?.trim() || null,
    );
    if (outcome.kind === 'approved' || outcome.kind === 'already_active') {
      return { id: userId, status: 'active', woredaIds: outcome.woredaIds };
    }
    if (outcome.kind === 'not_found') throw new NotFoundError();
    throw new ConflictError(
      'This worker is not waiting for approval.',
      'WORKER_NOT_PENDING',
    );
  }

  /**
   * Rejects a pending worker: status becomes 'rejected' and sign-in is
   * refused with the generic invalid-credentials error (the worker is
   * not told the decision by the API). Repeating a rejection is safe.
   * Rejecting an active worker is a 409 (that would be suspension,
   * which is out of scope here).
   */
  async reject(userId: string): Promise<RejectionResult> {
    const outcome = await this.users.rejectWorker(userId);
    if (outcome === 'not_found') throw new NotFoundError();
    if (outcome === 'not_pending') {
      throw new ConflictError(
        'This worker is not waiting for approval.',
        'WORKER_NOT_PENDING',
      );
    }
    return { id: userId, status: 'rejected' };
  }
}
