import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/** Phone lookup for SMS alerts (auth owns phone numbers). */
export abstract class SmsContactAdapter {
  /** E.164 phone of an active farmer, or null if unknown/inactive. Throws on outage. */
  abstract phoneFor(userId: string): Promise<string | null>;
}

function serviceToken(config: ConfigService): string {
  const raw = config.get<string>('INTERNAL_SERVICE_CREDENTIALS', '');
  for (const pair of raw.split(',')) {
    const i = pair.indexOf(':');
    if (i > 0 && pair.slice(0, i).trim() === 'notifications') {
      return pair.slice(i + 1).trim();
    }
  }
  return '';
}

/** GET {AUTH_URL}/internal/users/{id}/sms-contact with the service token. */
@Injectable()
export class HttpSmsContactAdapter extends SmsContactAdapter {
  constructor(private readonly config: ConfigService) {
    super();
  }

  async phoneFor(userId: string): Promise<string | null> {
    const base = this.config.get<string>(
      'AUTH_URL',
      'http://127.0.0.1:3001/v1',
    );
    const res = await fetch(
      `${base}/internal/users/${encodeURIComponent(userId)}/sms-contact`,
      {
        headers: { 'x-service-token': serviceToken(this.config) },
        signal: AbortSignal.timeout(5000),
      },
    );
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`auth_http_${res.status}`);
    const body = (await res.json()) as { phone?: unknown };
    return typeof body.phone === 'string' ? body.phone : null;
  }
}
