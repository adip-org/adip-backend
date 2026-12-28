import { Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { InjectPool, withTransaction } from '@app/common';

export interface OutboxRow {
  eventId: string;
  caseId: string;
  replyId: string;
  recipientId: string;
  occurredAt: string;
  cropDeliveredAt: string | null;
  notificationDeliveredAt: string | null;
}

interface OutboxSqlRow {
  event_id: string;
  case_id: string;
  reply_id: string;
  recipient_id: string;
  occurred_at: Date;
  crop_delivered_at: Date | null;
  notification_delivered_at: Date | null;
}

function mapRow(row: OutboxSqlRow): OutboxRow {
  return {
    eventId: row.event_id,
    caseId: row.case_id,
    replyId: row.reply_id,
    recipientId: row.recipient_id,
    occurredAt: row.occurred_at.toISOString(),
    cropDeliveredAt: row.crop_delivered_at
      ? row.crop_delivered_at.toISOString()
      : null,
    notificationDeliveredAt: row.notification_delivered_at
      ? row.notification_delivered_at.toISOString()
      : null,
  };
}

const OUTBOX_RETURNING = `
  event_id, case_id, reply_id, recipient_id, occurred_at,
  crop_delivered_at, notification_delivered_at
`;

@Injectable()
export class OutboxRepository {
  constructor(@InjectPool() private readonly pool: Pool) {}

  async findByReplyId(replyId: string): Promise<OutboxRow | null> {
    const { rows } = await this.pool.query<OutboxSqlRow>(
      `SELECT ${OUTBOX_RETURNING}
       FROM expert_review.outbox
       WHERE reply_id = $1`,
      [replyId],
    );
    return rows[0] ? mapRow(rows[0]) : null;
  }

  async claimDue(limit = 5): Promise<OutboxRow[]> {
    return withTransaction(this.pool, async (client) => {
      const { rows } = await client.query<OutboxSqlRow>(
        `WITH due AS (
           SELECT event_id
           FROM expert_review.outbox
           WHERE (crop_delivered_at IS NULL OR notification_delivered_at IS NULL)
             AND next_at <= now()
             AND (lease_until IS NULL OR lease_until < now())
           ORDER BY next_at ASC
           LIMIT $1
           FOR UPDATE SKIP LOCKED
         )
         UPDATE expert_review.outbox o
         SET lease_until = now() + interval '60 seconds'
         FROM due
         WHERE o.event_id = due.event_id
         RETURNING o.event_id, o.case_id, o.reply_id, o.recipient_id, o.occurred_at,
                   o.crop_delivered_at, o.notification_delivered_at`,
        [Math.min(Math.max(limit, 1), 20)],
      );
      return rows.map(mapRow);
    });
  }

  async claimByReplyId(replyId: string): Promise<OutboxRow | null> {
    return withTransaction(this.pool, async (client) => {
      const { rows } = await client.query<OutboxSqlRow>(
        `UPDATE expert_review.outbox
         SET lease_until = now() + interval '60 seconds'
         WHERE reply_id = $1
           AND (crop_delivered_at IS NULL OR notification_delivered_at IS NULL)
           AND (lease_until IS NULL OR lease_until < now())
         RETURNING ${OUTBOX_RETURNING}`,
        [replyId],
      );
      if (rows[0]) return mapRow(rows[0]);
      const existing = await client.query<OutboxSqlRow>(
        `SELECT ${OUTBOX_RETURNING}
         FROM expert_review.outbox
         WHERE reply_id = $1`,
        [replyId],
      );
      const row = existing.rows[0] ? mapRow(existing.rows[0]) : null;
      if (row?.cropDeliveredAt && row.notificationDeliveredAt) return row;
      return null;
    });
  }

  async markCropDelivered(eventId: string): Promise<void> {
    await this.pool.query(
      `UPDATE expert_review.outbox
       SET crop_delivered_at = now(),
           error_code = NULL
       WHERE event_id = $1`,
      [eventId],
    );
  }

  async markNotificationDelivered(eventId: string): Promise<void> {
    await this.pool.query(
      `UPDATE expert_review.outbox
       SET notification_delivered_at = now(),
           lease_until = NULL,
           error_code = NULL
       WHERE event_id = $1`,
      [eventId],
    );
  }

  async markFailed(eventId: string, errorCode: string): Promise<void> {
    await this.pool.query(
      `UPDATE expert_review.outbox
       SET attempts = attempts + 1,
           lease_until = NULL,
           error_code = $2,
           next_at = now() + (LEAST(60, 5 * POWER(2, LEAST(attempts, 4))) * interval '1 second')
       WHERE event_id = $1`,
      [eventId, errorCode],
    );
  }
}
