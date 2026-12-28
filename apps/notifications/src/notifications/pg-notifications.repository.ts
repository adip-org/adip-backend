import { Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { InjectPool } from '@app/common';
import { NotificationRecord } from './domain/notification';
import {
  encodeCursor,
  type CreateNotificationResult,
  type ListNotificationsParams,
  type NotificationPageResult,
  NotificationsRepository,
} from './notifications.repository';

interface NotificationSqlRow {
  id: string;
  event_id: string;
  case_id: string;
  reply_id: string;
  recipient_id: string;
  message: string;
  read_at: Date | null;
  occurred_at: Date;
  created_at: Date;
}

function mapRow(row: NotificationSqlRow): NotificationRecord {
  return {
    id: row.id,
    eventId: row.event_id,
    caseId: row.case_id,
    replyId: row.reply_id,
    recipientId: row.recipient_id,
    message: row.message,
    readAt: row.read_at,
    occurredAt: row.occurred_at,
    createdAt: row.created_at,
  };
}

const SELECT_COLUMNS = `
  id, event_id, case_id, reply_id, recipient_id, message, read_at, occurred_at, created_at
`;

@Injectable()
export class PgNotificationsRepository extends NotificationsRepository {
  constructor(@InjectPool() private readonly pool: Pool) {
    super();
  }

  async createIfAbsent(
    notification: NotificationRecord,
  ): Promise<CreateNotificationResult> {
    const inserted = await this.pool.query<NotificationSqlRow>(
      `INSERT INTO notifications.notifications
         (id, event_id, case_id, reply_id, recipient_id, message, read_at, occurred_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (event_id) DO NOTHING
       RETURNING ${SELECT_COLUMNS}`,
      [
        notification.id,
        notification.eventId,
        notification.caseId,
        notification.replyId,
        notification.recipientId,
        notification.message,
        notification.readAt,
        notification.occurredAt,
        notification.createdAt,
      ],
    );
    if (inserted.rows[0]) {
      return { status: 'created', notification: mapRow(inserted.rows[0]) };
    }
    const existing = await this.pool.query<NotificationSqlRow>(
      `SELECT ${SELECT_COLUMNS}
       FROM notifications.notifications
       WHERE event_id = $1`,
      [notification.eventId],
    );
    return {
      status: 'duplicate',
      notification: mapRow(existing.rows[0]),
    };
  }

  async listByRecipient(
    params: ListNotificationsParams,
  ): Promise<NotificationPageResult> {
    const unread = await this.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n
       FROM notifications.notifications
       WHERE recipient_id = $1 AND read_at IS NULL`,
      [params.recipientId],
    );
    const values: unknown[] = [params.recipientId, params.limit + 1];
    let cursorClause = '';
    if (params.cursorCreatedAt && params.cursorId) {
      cursorClause = 'AND (created_at, id) < ($3::timestamptz, $4::uuid)';
      values.push(params.cursorCreatedAt, params.cursorId);
    }
    const { rows } = await this.pool.query<NotificationSqlRow>(
      `SELECT ${SELECT_COLUMNS}
       FROM notifications.notifications
       WHERE recipient_id = $1
       ${cursorClause}
       ORDER BY created_at DESC, id DESC
       LIMIT $2`,
      values,
    );
    const hasMore = rows.length > params.limit;
    const slice = hasMore ? rows.slice(0, params.limit) : rows;
    const last = slice.at(-1);
    return {
      items: slice.map(mapRow),
      nextCursor:
        hasMore && last ? encodeCursor(last.created_at, last.id) : null,
      unreadCount: unread.rows[0]?.n ?? 0,
    };
  }

  async findByIdForRecipient(
    notificationId: string,
    recipientId: string,
  ): Promise<NotificationRecord | null> {
    const { rows } = await this.pool.query<NotificationSqlRow>(
      `SELECT ${SELECT_COLUMNS}
       FROM notifications.notifications
       WHERE id = $1 AND recipient_id = $2`,
      [notificationId, recipientId],
    );
    return rows[0] ? mapRow(rows[0]) : null;
  }

  async markAsRead(
    notificationId: string,
    recipientId: string,
    readAt: Date,
  ): Promise<NotificationRecord | null> {
    const { rows } = await this.pool.query<NotificationSqlRow>(
      `UPDATE notifications.notifications
       SET read_at = COALESCE(read_at, $3)
       WHERE id = $1 AND recipient_id = $2
       RETURNING ${SELECT_COLUMNS}`,
      [notificationId, recipientId, readAt],
    );
    return rows[0] ? mapRow(rows[0]) : null;
  }
}
