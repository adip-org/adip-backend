import { SmsError, SmsSender } from './sms-sender';

export const AFROMESSAGE_DEFAULT_BASE_URL = 'https://api.afromessage.com/api';

export interface AfroMessageSettings {
  apiKey: string;
  /** "from": the system identifier id from the AfroMessage dashboard. */
  identifierId?: string;
  /** "sender": an approved sender name (verified accounts only). */
  senderName?: string;
  baseUrl?: string;
}

/** Reads AfroMessage settings from env, or null when SMS is not configured. */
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
}

/**
 * AfroMessage (Ethiopian SMS gateway) sender: POST {base}/send with a Bearer
 * API key and JSON {to, message, from?, sender?}. The reply carries
 * acknowledge: "success" | "error". The key never appears in logs or errors.
 */
export class AfroMessageSmsSender extends SmsSender {
  readonly enabled = true;

  constructor(
    private readonly settings: AfroMessageSettings,
    private readonly fetchFn: typeof fetch = fetch,
  ) {
    super();
  }

  async send(phoneE164: string, message: string): Promise<void> {
    const base = (
      this.settings.baseUrl ?? AFROMESSAGE_DEFAULT_BASE_URL
    ).replace(/\/+$/, '');
    let res: Response;
    try {
      res = await this.fetchFn(`${base}/send`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.settings.apiKey}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          to: phoneE164,
          message,
          ...(this.settings.identifierId
            ? { from: this.settings.identifierId }
            : {}),
          ...(this.settings.senderName
            ? { sender: this.settings.senderName }
            : {}),
        }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new SmsError('network');
    }
    if (res.status === 401) throw new SmsError('unauthorized_or_no_balance');
    if (!res.ok) throw new SmsError(`http_${res.status}`);
    let body: AfroMessageReply;
    try {
      body = (await res.json()) as AfroMessageReply;
    } catch {
      throw new SmsError('bad_response');
    }
    if (body.acknowledge !== 'success') throw new SmsError('rejected');
  }
}
