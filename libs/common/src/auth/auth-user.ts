export const ROLES = ['farmer', 'extension_worker'] as const;
export type Role = (typeof ROLES)[number];

/** The verified caller, taken only from a valid access token. */
export interface AuthUser {
  id: string;
  role: Role;
}

/** Claims inside the FarmWise access JWT. */
export interface AccessTokenClaims {
  sub: string;
  role: Role;
  iss: string;
  aud: string;
  iat: number;
  exp: number;
}

export const JWT_ALGORITHM = 'RS256' as const;
export const JWT_ISSUER_DEFAULT = 'adip-auth';
export const JWT_AUDIENCE_DEFAULT = 'adip-api';
export const ACCESS_TOKEN_TTL_SECONDS = 3600;

export function isRole(value: unknown): value is Role {
  return (
    typeof value === 'string' && (ROLES as readonly string[]).includes(value)
  );
}
