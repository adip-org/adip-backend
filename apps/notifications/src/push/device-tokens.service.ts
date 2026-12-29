import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  DeviceTokensRepository,
  type DevicePlatform,
} from './device-tokens.repository';

@Injectable()
export class DeviceTokensService {
  constructor(private readonly repo: DeviceTokensRepository) {}

  register(userId: string, token: string, platform: DevicePlatform) {
    return this.repo.upsert(randomUUID(), userId, token, platform);
  }

  /** Idempotent; another user's token is left alone (and not revealed). */
  unregister(userId: string, token: string) {
    return this.repo.removeForUser(userId, token);
  }
}
