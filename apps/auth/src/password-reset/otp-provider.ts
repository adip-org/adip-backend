/**
 * One-time-code provider for password reset (CR-010). The auth service
 * never sees or stores the code itself: the provider sends it by SMS and
 * later verifies it. `vc` is the provider's verification-session id,
 * stored server-side only and never returned to the client.
 */
export abstract class OtpProvider {
  /** False when no provider is configured; requests then send nothing. */
  abstract readonly enabled: boolean;
  /** Sends a code to the phone; resolves with the verification id (`vc`). */
  abstract challenge(phoneE164: string): Promise<string>;
  /** True when `code` is the code sent for this verification id. */
  abstract verify(
    phoneE164: string,
    code: string,
    vc: string,
  ): Promise<boolean>;
}

export class OtpError extends Error {
  constructor(readonly code: string) {
    super(`OTP provider error: ${code}`);
    this.name = 'OtpError';
  }
}

/** Used when AfroMessage is not configured: reset simply sends nothing. */
export class NoopOtpProvider extends OtpProvider {
  readonly enabled = false;

  challenge(): Promise<string> {
    return Promise.reject(new OtpError('not_configured'));
  }

  verify(): Promise<boolean> {
    return Promise.resolve(false);
  }
}
