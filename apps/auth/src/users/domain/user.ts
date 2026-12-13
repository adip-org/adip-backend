import type { Role } from '@app/common';

export const ACCOUNT_STATUSES = [
  'active',
  'pending_approval',
  'suspended',
] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export function isAccountStatus(value: unknown): value is AccountStatus {
  return (
    typeof value === 'string' &&
    (ACCOUNT_STATUSES as readonly string[]).includes(value)
  );
}

/** A row of auth.users plus the woreda context, as the repository returns it. */
export interface UserRecord {
  id: string;
  fullName: string;
  phoneNormalized: string;
  passwordHash: string;
  role: Role;
  status: AccountStatus;
  /** Farmer: their own woreda. Extension worker: currently assigned woredas. */
  woredaIds: string[];
}

/** Public identity shape (OpenAPI `User` / `Identity`). No phone, no hash. */
export interface UserView {
  id: string;
  role: Role;
  woredaIds: string[];
}

export function toUserView(user: UserRecord): UserView {
  return { id: user.id, role: user.role, woredaIds: [...user.woredaIds] };
}

/** What the registration service asks the repository to insert. */
export interface NewUser {
  id: string;
  fullName: string;
  phoneNormalized: string;
  passwordHash: string;
  role: Role;
  status: AccountStatus;
  /** Farmers: their woreda. Workers: null (assignments come with approval). */
  woredaId: string | null;
  /** Workers only: the woreda they asked to serve, assigned on approval. */
  requestedWoredaId: string | null;
}

export const AREA_LEVELS = ['region', 'zone', 'woreda'] as const;
export type AreaLevel = (typeof AREA_LEVELS)[number];

/** One level of the Ethiopian region › zone › woreda hierarchy. */
export interface AdminArea {
  id: string;
  name: string;
  level: AreaLevel;
}
