import { Injectable } from '@nestjs/common';
import { NotificationRecord } from './domain/notification';

export interface NotificationPageResult {
  items: NotificationRecord[];
  nextCursor: string | null;
  unreadCount: number;
}

export interface ListNotificationsParams {
  recipientId: string;
  limit: number;
  cursorCreatedAt?: string;
  cursorId?: string;
}

export type CreateNotificationResult =
  | { status: 'created'; notification: NotificationRecord }
  | { status: 'duplicate'; notification: NotificationRecord };

export abstract class NotificationsRepository {
  abstract createIfAbsent(
    notification: NotificationRecord,
  ): Promise<CreateNotificationResult>;
  abstract listByRecipient(
    params: ListNotificationsParams,
  ): Promise<NotificationPageResult>;
  abstract findByIdForRecipient(
    notificationId: string,
    recipientId: string,
  ): Promise<NotificationRecord | null>;
  abstract markAsRead(
    notificationId: string,
    recipientId: string,
    readAt: Date,
  ): Promise<NotificationRecord | null>;
}

@Injectable()
export class InMemoryNotificationsRepository extends NotificationsRepository {
  private readonly notifications: NotificationRecord[] = [];

  createIfAbsent(
    notification: NotificationRecord,
  ): Promise<CreateNotificationResult> {
    const existing = this.notifications.find(
      (n) => n.eventId === notification.eventId,
    );
    if (existing) {
      return Promise.resolve({ status: 'duplicate', notification: existing });
    }
    this.notifications.push(notification);
    return Promise.resolve({ status: 'created', notification });
  }

  listByRecipient(
    params: ListNotificationsParams,
  ): Promise<NotificationPageResult> {
    const recipientNotifications = this.notifications.filter(
      (n) => n.recipientId === params.recipientId,
    );

    const unreadCount = recipientNotifications.filter(
      (n) => n.readAt === null,
    ).length;

    const sorted = [...recipientNotifications].sort((a, b) => {
      const createdAtDiff = b.createdAt.getTime() - a.createdAt.getTime();
      if (createdAtDiff !== 0) return createdAtDiff;
      return b.id.localeCompare(a.id);
    });

    const filtered = sorted.filter((notification) => {
      if (!params.cursorCreatedAt || !params.cursorId) return true;
      const cursorTime = Date.parse(params.cursorCreatedAt);
      const notificationTime = notification.createdAt.getTime();
      if (Number.isNaN(cursorTime)) return true;
      if (notificationTime < cursorTime) return true;
      if (notificationTime > cursorTime) return false;
      return notification.id.localeCompare(params.cursorId) < 0;
    });

    const hasMore = filtered.length > params.limit;
    const items = hasMore ? filtered.slice(0, params.limit) : filtered;
    const last = items.at(-1);

    return Promise.resolve({
      items,
      nextCursor:
        hasMore && last ? encodeCursor(last.createdAt, last.id) : null,
      unreadCount,
    });
  }

  findByIdForRecipient(
    notificationId: string,
    recipientId: string,
  ): Promise<NotificationRecord | null> {
    return Promise.resolve(
      this.notifications.find(
        (n) => n.id === notificationId && n.recipientId === recipientId,
      ) ?? null,
    );
  }

  async markAsRead(
    notificationId: string,
    recipientId: string,
    readAt: Date,
  ): Promise<NotificationRecord | null> {
    const notification = await this.findByIdForRecipient(
      notificationId,
      recipientId,
    );
    if (!notification) return null;
    if (notification.readAt === null) {
      notification.readAt = readAt;
    }
    return notification;
  }
}

export function encodeCursor(createdAt: Date, id: string): string {
  return Buffer.from(`${createdAt.toISOString()}|${id}`).toString('base64url');
}

export function decodeCursor(
  cursor?: string,
): { createdAt: string; id: string } | null {
  if (!cursor) return null;
  try {
    const raw = Buffer.from(cursor, 'base64url').toString('utf8');
    const separatorIndex = raw.lastIndexOf('|');
    if (separatorIndex <= 0) return null;
    const createdAt = raw.slice(0, separatorIndex);
    const id = raw.slice(separatorIndex + 1);
    if (!createdAt || !id) return null;
    if (Number.isNaN(Date.parse(createdAt))) return null;
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    return { createdAt, id };
  } catch {
    return null;
  }
}
