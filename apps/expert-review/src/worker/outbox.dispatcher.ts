import {
  Inject,
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import {
  CROP_DELIVERY_ADAPTER,
  type CropDeliveryAdapter,
  type WorkerRepliedPayload,
} from './adapters/crop-delivery.adapter';
import {
  NOTIFICATION_DELIVERY_ADAPTER,
  type NotificationDeliveryAdapter,
} from './adapters/notification-delivery.adapter';
import { OutboxRepository, type OutboxRow } from './outbox.repository';

@Injectable()
export class OutboxDispatcher implements OnModuleInit, OnModuleDestroy {
  private pollTimer?: NodeJS.Timeout;
  private polling = false;

  constructor(
    private readonly repo: OutboxRepository,
    @Inject(CROP_DELIVERY_ADAPTER) private readonly crop: CropDeliveryAdapter,
    @Inject(NOTIFICATION_DELIVERY_ADAPTER)
    private readonly notifications: NotificationDeliveryAdapter,
  ) {}

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;
    this.pollTimer = setInterval(() => {
      void this.runBackgroundPoll();
    }, 3000);
    this.pollTimer.unref();
    void this.runBackgroundPoll();
  }

  onModuleDestroy(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = undefined;
    }
  }

  async deliverReply(replyId: string): Promise<void> {
    const claimed = await this.repo.claimByReplyId(replyId);
    if (!claimed) return;
    if (claimed.cropDeliveredAt && claimed.notificationDeliveredAt) return;
    await this.deliverOne(claimed);
  }

  async deliverDue(): Promise<void> {
    const rows = await this.repo.claimDue();
    for (const row of rows) {
      await this.deliverOne(row);
    }
  }

  private async runBackgroundPoll(): Promise<void> {
    if (this.polling) return;
    this.polling = true;
    try {
      await this.deliverDue();
    } catch {
      // Keep the poll alive after a transient database error.
    } finally {
      this.polling = false;
    }
  }

  private async deliverOne(row: OutboxRow): Promise<void> {
    const payload = toPayload(row);
    if (!row.cropDeliveredAt) {
      try {
        await this.crop.deliver(payload);
        await this.repo.markCropDelivered(row.eventId);
      } catch {
        await this.repo.markFailed(row.eventId, 'CROP_UNAVAILABLE');
        return;
      }
    }
    if (!row.notificationDeliveredAt) {
      try {
        await this.notifications.deliver(payload);
        await this.repo.markNotificationDelivered(row.eventId);
      } catch {
        await this.repo.markFailed(row.eventId, 'NOTIFICATION_UNAVAILABLE');
      }
    }
  }
}

function toPayload(row: OutboxRow): WorkerRepliedPayload {
  return {
    eventId: row.eventId,
    caseId: row.caseId,
    replyId: row.replyId,
    recipientId: row.recipientId,
    occurredAt: row.occurredAt,
  };
}
