import {
  CanActivate,
  ExecutionContext,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { ForbiddenError, UnauthenticatedError } from '../errors/app-errors';

export const SERVICE_CALLERS_KEY = 'fw:service-callers';
/** Which services may call this internal route (caller allowlist). */
export const AllowedCallers = (...callers: string[]) =>
  SetMetadata(SERVICE_CALLERS_KEY, callers);

/**
 * Parses INTERNAL_SERVICE_CREDENTIALS = "caller:secret,caller:secret".
 * Each caller has its own secret, so a receiver knows who is calling.
 */
export function parseServiceCredentials(
  raw: string | undefined,
): Map<string, Buffer> {
  const map = new Map<string, Buffer>();
  for (const pair of (raw ?? '').split(',')) {
    const idx = pair.indexOf(':');
    if (idx <= 0) continue;
    const caller = pair.slice(0, idx).trim();
    const secret = pair.slice(idx + 1).trim();
    if (caller && secret.length >= 16) map.set(caller, Buffer.from(secret));
  }
  return map;
}

/** Guards `/internal/*` routes: valid X-Service-Token + caller on the allowlist. */
@Injectable()
export class ServiceTokenGuard implements CanActivate {
  private readonly credentials: Map<string, Buffer>;

  constructor(
    config: ConfigService,
    private readonly reflector: Reflector,
  ) {
    this.credentials = parseServiceCredentials(
      config.get<string>('INTERNAL_SERVICE_CREDENTIALS'),
    );
  }

  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx
      .switchToHttp()
      .getRequest<Request & { serviceCaller?: string }>();
    const presented = Buffer.from(req.header('x-service-token') ?? '');
    const caller = this.match(presented);
    if (!caller) throw new UnauthenticatedError();

    const allowed = this.reflector.getAllAndOverride<string[] | undefined>(
      SERVICE_CALLERS_KEY,
      [ctx.getHandler(), ctx.getClass()],
    );
    if (!allowed?.includes(caller)) throw new ForbiddenError();

    req.serviceCaller = caller;
    return true;
  }

  private match(presented: Buffer): string | undefined {
    let found: string | undefined;
    // Compare against every secret (constant-time each) without early exit.
    for (const [caller, secret] of this.credentials) {
      if (
        secret.length === presented.length &&
        timingSafeEqual(secret, presented)
      ) {
        found = caller;
      }
    }
    return found;
  }
}
