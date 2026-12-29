import { OtpError, OtpProvider } from './otp-provider';

export const AFROMESSAGE_DEFAULT_BASE_URL = 'https://api.afromessage.com/api';
export const OTP_CODE_LENGTH = 6;
export const OTP_TTL_SECONDS = 600;

export interface AfroMessageSettings {
  apiKey: string;
  /** "from": the system identifier id from the AfroMessage dashboard. */
  identifierId?: string;
  /** "sender": an approved sender name (verified accounts only). */
  senderName?: string;
  baseUrl?: string;
}

/**
 * Same env names as the CR-005 SMS sender in notifications, so one
 * AfroMessage account/key serves both. Null when not configured.
 */
export function afroMessageSettingsFromEnv(
  get: (key: string) => string | undefined,
): AfroMessageSettings | null {
  const apiKey = get('AFROMESSAGE_API_KEY')?.trim();
  if (!apiKey) return null;
  return {
    apiKey,
    identifierId: get('AFROMESSAGE_IDENTIFIER_ID')?.trim() || undefined,
    senderName: get('AFROMESSAGE_SENDER_NAME')?.trim() || undefined,
    baseUrl: get('AFROMESSAGE_BASE_URL')?.trim() || undefined,
  };
}

interface AfroMessageReply {
  acknowledge?: string;
  response?: unknown;
}

/**
 * AfroMessage one-time codes: GET {base}/challenge sends the SMS and
 * returns a verification id (`vc`); GET {base}/verify checks the code
 * against it. Same Bearer key as CR-005. The key, the phone number and
 * the code never appear in logs or errors.
 *
 * The exact challenge response shape and the `t` template placeholder
 * still need one live verification against a real AfroMessage account
 * (see CR-010); `vc` is therefore read defensively from the shapes the
 * public SDK documents (`response.vc`, `response.verificationCode`).
 */
export class AfroMessageOtpProvider extends OtpProvider {
  readonly enabled = true;

  constructor(
    private readonly settings: AfroMessageSettings,
    private readonly fetchFn: typeof fetch = fetch,
  ) {
    super();
  }

  async challenge(phoneE164: string): Promise<string> {
    const params = new URLSearchParams({
      to: phoneE164,
      len: String(OTP_CODE_LENGTH),
      t: 'FarmWise password reset code: {code}. It expires in 10 minutes.',
      ttl: String(OTP_TTL_SECONDS),
      ...(this.settings.identifierId
        ? { from: this.settings.identifierId }
        : {}),
      ...(this.settings.senderName ? { sender: this.settings.senderName } : {}),
    });
    const body = await this.get(`/challenge?${params.toString()}`);
    const vc = readVerificationId(body.response);
    if (!vc) throw new OtpError('bad_response');
    return vc;
  }

  async verify(phoneE164: string, code: string, vc: string): Promise<boolean> {
    const params = new URLSearchParams({ to: phoneE164, code, vc });
    try {
      await this.get(`/verify?${params.toString()}`);
      return true;
    } catch (err) {
      // A rejected code is a normal outcome, not a provider failure.
      if (err instanceof OtpError && err.code === 'rejected') return false;
      throw err;
    }
  }

  private async get(path: string): Promise<AfroMessageReply> {
    const base = (
      this.settings.baseUrl ?? AFROMESSAGE_DEFAULT_BASE_URL
    ).replace(/\/+$/, '');
    let res: Response;
    try {
      res = await this.fetchFn(`${base}${path}`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${this.settings.apiKey}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new OtpError('network');
    }
    if (res.status === 401) throw new OtpError('unauthorized_or_no_balance');
    if (!res.ok) throw new OtpError(`http_${res.status}`);
    let body: AfroMessageReply;
    try {
      body = (await res.json()) as AfroMessageReply;
    } catch {
      throw new OtpError('bad_response');
    }
    if (body.acknowledge !== 'success') throw new OtpError('rejected');
    return body;
  }
}

function readVerificationId(response: unknown): string | null {
  if (typeof response === 'string' && response.trim()) return response;
  if (response && typeof response === 'object') {
    const record = response as Record<string, unknown>;
    for (const key of ['vc', 'verificationCode', 'verification_code', 'id']) {
      const value = record[key];
      if (typeof value === 'string' && value.trim()) return value;
      if (typeof value === 'number') return String(value);
    }
  }
  return null;
}
