import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { serviceTokenFor } from './service-token';
import {
  postWorkerReplied,
  type WorkerRepliedPayload,
} from './crop-delivery.adapter';

export const NOTIFICATION_DELIVERY_ADAPTER = Symbol(
  'NOTIFICATION_DELIVERY_ADAPTER',
);

export interface NotificationDeliveryAdapter {
  deliver(event: WorkerRepliedPayload): Promise<void>;
}

@Injectable()
export class HttpNotificationDeliveryAdapter implements NotificationDeliveryAdapter {
  constructor(private readonly config: ConfigService) {}

  async deliver(event: WorkerRepliedPayload): Promise<void> {
    const baseUrl = this.config.get<string>(
      'NOTIFICATION_URL',
      'http://127.0.0.1:3005/v1',
    );
    await postWorkerReplied(
      `${baseUrl}/internal/events/worker-replied`,
      serviceTokenFor('expert-review', this.config),
      event,
    );
  }
}
