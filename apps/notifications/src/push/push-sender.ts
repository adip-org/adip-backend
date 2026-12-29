/**
 * One OS-level push. Never put symptoms, advice text, phone numbers or
 * photos here: only generic text plus ids the app uses to open the case.
 */
export interface PushMessage {
  title: string;
  body: string;
  data: { caseId: string; notificationId: string };
}

export interface PushResult {
  /** Tokens the provider says are unregistered or invalid. */
  invalidTokens: string[];
}

export abstract class PushSender {
  /** True when a real provider is configured. */
  abstract readonly enabled: boolean;
  abstract send(tokens: string[], message: PushMessage): Promise<PushResult>;
}

/** Default when FCM credentials are not set: local runs and CI keep working. */
export class NoopPushSender extends PushSender {
  readonly enabled = false;

  send(): Promise<PushResult> {
    return Promise.resolve({ invalidTokens: [] });
  }
}
