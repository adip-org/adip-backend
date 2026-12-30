import type { Role } from '@app/common';

export const ACCOUNT_STATUSES = [
  'active',
  'pending_approval',
  'suspended',
  'rejected',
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
  /** Extension workers: office-issued staff ID, when the office has set one. */
  staffId: string | null;
}

/** One woreda with its display name and parents (profile screens). */
export interface WoredaRef {
  id: string;
  name: string;
  /** Parent zone name; null for a woreda without a seeded parent. */
  zone: string | null;
  /** Grandparent region name; null when the chain is incomplete. */
  region: string | null;
}

/**
 * The signed-in user's own account details (GET /me/profile, F06/E05).
 * Only ever returned to the account owner.
 */
export interface ProfileView {
  id: string;
  role: Role;
  fullName: string;
  /** E.164, e.g. +251911223344. */
  phone: string;
  /** Workers: office-issued staff ID or null. Farmers: always null. */
  staffId: string | null;
  /** Farmer: their woreda. Worker: currently assigned woredas. Alphabetical. */
  woredas: WoredaRef[];
}

/** Fields a user may change on their own profile. Undefined = keep. */
/**
 * The signed-in user's own account export (GET /me/export, CR-015).
 * Auth-service data only in this slice: cases/photos, referrals and
 * notifications live in other services and are NOT included yet
 * (see docs/features/account-deletion-export.md). No password hash.
 */
export interface AccountExportView {
  exportedAt: string;
  account: ProfileView & {
    status: AccountStatus;
    /** ISO timestamp the account was created. */
    createdAt: string;
  };
}

export interface ProfileChanges {
  fullName?: string;
  phoneNormalized?: string;
  /** Farmers only. */
  woredaId?: string;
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
