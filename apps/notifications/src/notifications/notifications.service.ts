import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConflictError, NotFoundError } from '@app/common';
import { ListNotificationsQueryDto } from './dto/list-notifications-query.dto';
import { NotificationPageDto } from './dto/notification-page.dto';
import { NotificationDto } from './dto/notification.dto';
import { WorkerRepliedEventDto } from './dto/worker-replied-event.dto';
import { NotificationRecord, toNotificationView } from './domain/notification';
import { PushDispatcher } from '../push/push-dispatcher';
import {
  NotificationsRepository,
  decodeCursor,
} from './notifications.repository';

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const DEFAULT_NOTIFICATION_MESSAGE = 'Your crop report has received a reply.';

@Injectable()
export class NotificationsService {
  constructor(
    private readonly repo: NotificationsRepository,
    private readonly push: PushDispatcher,
  ) {}

  async processWorkerReplied(
    event: WorkerRepliedEventDto,
  ): Promise<NotificationDto> {
    const result = await this.repo.createIfAbsent({
      id: randomUUID(),
      eventId: event.eventId,
      caseId: event.caseId,
      replyId: event.replyId,
      recipientId: event.recipientId,
      message: DEFAULT_NOTIFICATION_MESSAGE,
      readAt: null,
      occurredAt: new Date(event.occurredAt),
      createdAt: new Date(),
    });

    if (result.status === 'duplicate') {
      if (this.isSameEvent(result.notification, event)) {
        return toNotificationView(result.notification);
      }
      throw new ConflictError();
    }

    // The inbox row is committed; the OS push is best effort and never throws.
    // Retried events (duplicates above) do not push twice.
    await this.push.notifyReply(
      result.notification.recipientId,
      result.notification.caseId,
      result.notification.id,
    );
    return toNotificationView(result.notification);
  }

  async listNotifications(
    recipientId: string,
    query: ListNotificationsQueryDto,
  ): Promise<NotificationPageDto> {
    const limit = this.normalizeLimit(query.limit);
    const cursor = decodeCursor(query.cursor);

    const page = await this.repo.listByRecipient({
      recipientId,
      limit,
      cursorCreatedAt: cursor?.createdAt,
      cursorId: cursor?.id,
    });

    return {
      items: page.items.map(toNotificationView),
      nextCursor: page.nextCursor,
      unreadCount: page.unreadCount,
    };
  }

  async markAsRead(
    notificationId: string,
    recipientId: string,
  ): Promise<NotificationDto> {
    const notification = await this.repo.markAsRead(
      notificationId,
      recipientId,
      new Date(),
    );
    if (!notification) {
      throw new NotFoundError();
    }
    return toNotificationView(notification);
  }

  private normalizeLimit(limit?: number): number {
    if (limit === undefined) return DEFAULT_LIMIT;
    if (!Number.isFinite(limit)) return DEFAULT_LIMIT;
    return Math.min(Math.max(Math.trunc(limit), 1), MAX_LIMIT);
  }

  private isSameEvent(
    existing: Pick<
      NotificationRecord,
      'caseId' | 'replyId' | 'recipientId' | 'occurredAt'
    >,
    event: WorkerRepliedEventDto,
  ): boolean {
    return (
      existing.caseId === event.caseId &&
      existing.replyId === event.replyId &&
      existing.recipientId === event.recipientId &&
      existing.occurredAt.getTime() === new Date(event.occurredAt).getTime()
    );
  }
}
