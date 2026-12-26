import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DependencyUnavailableError, NotFoundError } from '@app/common';
import { serviceTokenFor } from './service-token';

export const IDENTITY_ADAPTER = Symbol('IDENTITY_ADAPTER');

export interface IdentityInfo {
  id: string;
  role: 'farmer' | 'extension_worker';
  woredaIds: string[];
}

export interface IdentityAdapter {
  getUser(userId: string): Promise<IdentityInfo>;
}

/** Reads verified user identity and current woreda assignments from the auth service. */
@Injectable()
export class HttpIdentityAdapter implements IdentityAdapter {
  constructor(private readonly config: ConfigService) {}

  async getUser(userId: string): Promise<IdentityInfo> {
    const baseUrl = this.config.get<string>(
      'AUTH_URL',
      'http://127.0.0.1:3001/v1',
    );
    const token = serviceTokenFor('report-management', this.config);
    let res: Response;
    try {
      res = await fetch(`${baseUrl}/internal/users/${userId}`, {
        headers: { 'x-service-token': token },
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      throw new DependencyUnavailableError();
    }
    if (res.status === 404) throw new NotFoundError();
    if (!res.ok) throw new DependencyUnavailableError();
    return (await res.json()) as IdentityInfo;
  }
}
