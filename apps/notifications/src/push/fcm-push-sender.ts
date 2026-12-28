import { readFileSync } from 'node:fs';
import { Logger } from '@nestjs/common';
import { cert, deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { getMessaging, type Messaging } from 'firebase-admin/messaging';
import { PushSender, type PushMessage, type PushResult } from './push-sender';

/** Android channel the app creates for expert replies. */
export const ANDROID_CHANNEL_ID = 'expert_replies';

/** FCM error codes that mean the token will never work again. */
const INVALID_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

/** FCM allows at most 500 tokens per multicast. */
const BATCH = 500;

/** The slice of firebase-admin messaging this adapter uses (mocked in tests). */
export type FcmMessaging = Pick<Messaging, 'sendEachForMulticast'>;

/**
 * Firebase Cloud Messaging sender. Credentials come from a service-account
 * JSON: FCM_SERVICE_ACCOUNT_FILE (path) or FCM_SERVICE_ACCOUNT_JSON (one-line
 * JSON). Never log tokens, credentials or message bodies.
 */
export class FcmPushSender extends PushSender {
  readonly enabled = true;
  private readonly logger = new Logger(FcmPushSender.name);

  constructor(
    private readonly messaging: FcmMessaging,
    private readonly app?: App,
  ) {
    super();
  }

  static fromServiceAccount(json: string): FcmPushSender {
    const account = JSON.parse(json) as Record<string, string>;
    const app = initializeApp(
      { credential: cert(account), projectId: account.project_id },
      `adip-notifications-${Date.now()}`,
    );
    return new FcmPushSender(getMessaging(app), app);
  }

  async send(tokens: string[], message: PushMessage): Promise<PushResult> {
    const invalidTokens: string[] = [];
    for (let i = 0; i < tokens.length; i += BATCH) {
      const batch = tokens.slice(i, i + BATCH);
      const res = await this.messaging.sendEachForMulticast({
        tokens: batch,
        notification: { title: message.title, body: message.body },
        data: { ...message.data },
        android: {
          priority: 'high',
          notification: { channelId: ANDROID_CHANNEL_ID },
        },
      });
      res.responses.forEach((r, j) => {
        if (r.success) return;
        const code = r.error?.code ?? 'unknown';
        if (INVALID_TOKEN_CODES.has(code)) {
          invalidTokens.push(batch[j]);
        } else {
          this.logger.warn(`push failed: ${code}`);
        }
      });
    }
    return { invalidTokens };
  }

  async onModuleDestroy(): Promise<void> {
    if (this.app) await deleteApp(this.app);
  }
}

/** Reads the service account from env, or null when push is not configured. */
export function serviceAccountFromEnv(
  get: (key: string) => string | undefined,
): string | null {
  const inline = get('FCM_SERVICE_ACCOUNT_JSON')?.trim();
  if (inline) return inline;
  const file = get('FCM_SERVICE_ACCOUNT_FILE')?.trim();
  if (file) return readFileSync(file, 'utf8');
  return null;
}
