export interface NotificationRecord {
  id: string;
  eventId: string;
  caseId: string;
  replyId: string;
  recipientId: string;
  message: string;
  readAt: Date | null;
  occurredAt: Date;
  createdAt: Date;
}

export interface NotificationView {
  id: string;
  caseId: string;
  message: string;
  readAt: string | null;
  createdAt: string;
}

export function toNotificationView(
  notification: NotificationRecord,
): NotificationView {
  return {
    id: notification.id,
    caseId: notification.caseId,
    message: notification.message,
    readAt: notification.readAt ? notification.readAt.toISOString() : null,
    createdAt: notification.createdAt.toISOString(),
  };
}
