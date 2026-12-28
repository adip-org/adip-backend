import { Injectable } from '@nestjs/common';

export type DevicePlatform = 'android' | 'ios' | 'web';

export const DEVICE_PLATFORMS: readonly DevicePlatform[] = [
  'android',
  'ios',
  'web',
];

/** Newest tokens kept per user; older ones are dropped on register. */
export const MAX_TOKENS_PER_USER = 10;

export interface DeviceTokenRecord {
  id: string;
  userId: string;
  token: string;
  platform: DevicePlatform;
  createdAt: Date;
  updatedAt: Date;
}

export abstract class DeviceTokensRepository {
  /**
   * Inserts the token for [userId] or moves an existing token to them
   * (another account signed in on the same device), then trims the user's
   * list to [MAX_TOKENS_PER_USER].
   */
  abstract upsert(
    id: string,
    userId: string,
    token: string,
    platform: DevicePlatform,
  ): Promise<void>;
  /** Deletes the token only if it belongs to [userId]. */
  abstract removeForUser(userId: string, token: string): Promise<void>;
  /** Deletes tokens FCM reported as no longer valid, whoever owns them. */
  abstract removeTokens(tokens: readonly string[]): Promise<void>;
  abstract tokensForUser(userId: string): Promise<string[]>;
}

/** Used by unit tests. */
@Injectable()
export class InMemoryDeviceTokensRepository extends DeviceTokensRepository {
  readonly rows: DeviceTokenRecord[] = [];

  upsert(
    id: string,
    userId: string,
    token: string,
    platform: DevicePlatform,
  ): Promise<void> {
    const now = new Date();
    const existing = this.rows.find((r) => r.token === token);
    if (existing) {
      existing.userId = userId;
      existing.platform = platform;
      existing.updatedAt = now;
    } else {
      this.rows.push({
        id,
        userId,
        token,
        platform,
        createdAt: now,
        updatedAt: now,
      });
    }
    const mine = this.rows
      .filter((r) => r.userId === userId)
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
    for (const old of mine.slice(MAX_TOKENS_PER_USER)) {
      this.rows.splice(this.rows.indexOf(old), 1);
    }
    return Promise.resolve();
  }

  removeForUser(userId: string, token: string): Promise<void> {
    const i = this.rows.findIndex(
      (r) => r.token === token && r.userId === userId,
    );
    if (i >= 0) this.rows.splice(i, 1);
    return Promise.resolve();
  }

  removeTokens(tokens: readonly string[]): Promise<void> {
    for (const t of tokens) {
      const i = this.rows.findIndex((r) => r.token === t);
      if (i >= 0) this.rows.splice(i, 1);
    }
    return Promise.resolve();
  }

  tokensForUser(userId: string): Promise<string[]> {
    return Promise.resolve(
      this.rows
        .filter((r) => r.userId === userId)
        .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
        .map((r) => r.token),
    );
  }
}
