/**
 * Text alerts (CR-005). Messages are generic: never symptoms, advice text
 * or photos. Never log the phone number or the message.
 */
export abstract class SmsSender {
  abstract readonly enabled: boolean;
  /** Throws SmsError on a provider rejection or network failure. */
  abstract send(phoneE164: string, message: string): Promise<void>;
}

export class SmsError extends Error {
  constructor(readonly code: string) {
    super(`sms failed: ${code}`);
    this.name = 'SmsError';
  }
}

/** Default when no AfroMessage API key is set (local runs and CI). */
export class NoopSmsSender extends SmsSender {
  readonly enabled = false;

  send(): Promise<void> {
    return Promise.resolve();
  }
}
