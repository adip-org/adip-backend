import {
  CanActivate,
  ExecutionContext,
  Injectable,
  SetMetadata,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { ForbiddenError, UnauthenticatedError } from '../errors/app-errors';
import {
  AccessTokenClaims,
  AuthUser,
  JWT_ALGORITHM,
  JWT_AUDIENCE_DEFAULT,
  JWT_ISSUER_DEFAULT,
  Role,
  isRole,
} from './auth-user';

type AuthedRequest = Request & { user?: AuthUser };

export const ROLES_KEY = 'fw:roles';
/** Restrict a route to one or more roles. Wrong role → 403. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

/** The verified user set by JwtAuthGuard. */
export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthUser => {
    const user = ctx.switchToHttp().getRequest<AuthedRequest>().user;
    if (!user) throw new UnauthenticatedError();
    return user;
  },
);

/**
 * Verifies the bearer token with the auth service's PUBLIC key:
 * fixed RS256, issuer, audience and expiry, then the role.
 * Ownership / woreda checks stay in each service.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const token = this.bearer(req);
    const claims = await this.verify(token);

    req.user = { id: claims.sub, role: claims.role };

    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(
      ROLES_KEY,
      [ctx.getHandler(), ctx.getClass()],
    );
    if (roles?.length && !roles.includes(claims.role)) {
      throw new ForbiddenError();
    }
    return true;
  }

  private bearer(req: Request): string {
    const header = req.header('authorization') ?? '';
    const [scheme, token] = header.split(' ');
    if (scheme !== 'Bearer' || !token) throw new UnauthenticatedError();
    return token;
  }

  private async verify(token: string): Promise<AccessTokenClaims> {
    try {
      const claims = await this.jwt.verifyAsync<AccessTokenClaims>(token, {
        publicKey: this.config.getOrThrow<string>('JWT_PUBLIC_KEY'),
        algorithms: [JWT_ALGORITHM],
        issuer: this.config.get<string>('JWT_ISSUER', JWT_ISSUER_DEFAULT),
        audience: this.config.get<string>('JWT_AUDIENCE', JWT_AUDIENCE_DEFAULT),
      });
      if (typeof claims.sub !== 'string' || !isRole(claims.role)) {
        throw new Error('bad claims');
      }
      return claims;
    } catch {
      throw new UnauthenticatedError(
        'SESSION_EXPIRED',
        'Your session has ended. Sign in again.',
      );
    }
  }
}
