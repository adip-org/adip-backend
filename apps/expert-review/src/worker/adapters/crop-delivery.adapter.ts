import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DependencyUnavailableError } from '@app/common';
import { serviceTokenFor } from './service-token';

export const CROP_DELIVERY_ADAPTER = Symbol('CROP_DELIVERY_ADAPTER');

export interface WorkerRepliedPayload {
  eventId: string;
  caseId: string;
  replyId: string;
  recipientId: string;
  occurredAt: string;
}

export interface CropDeliveryAdapter {
  deliver(event: WorkerRepliedPayload): Promise<void>;
}

@Injectable()
export class HttpCropDeliveryAdapter implements CropDeliveryAdapter {
  constructor(private readonly config: ConfigService) {}

  async deliver(event: WorkerRepliedPayload): Promise<void> {
    const baseUrl = this.config.get<string>(
      'CROP_URL',
      'http://127.0.0.1:3002/v1',
    );
    await postWorkerReplied(
      `${baseUrl}/internal/events/worker-replied`,
      serviceTokenFor('expert-review', this.config),
      event,
    );
  }
}

export async function postWorkerReplied(
  url: string,
  token: string,
  event: WorkerRepliedPayload,
): Promise<void> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-service-token': token,
      },
      body: JSON.stringify(event),
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw new DependencyUnavailableError();
  }
  if (res.status !== 204) throw new DependencyUnavailableError();
}
