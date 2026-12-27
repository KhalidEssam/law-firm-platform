import type { IdentityReviewState } from '@prisma/client';
export const IDENTITY_RESOLVER = Symbol('IdentityResolver');

export interface IdentityRecord {
  readonly reviewState: IdentityReviewState;
  readonly restoredAt: Date | null;
  readonly linkedAt: Date | null;
  readonly deletedAt: Date | null;
  readonly user: {
    readonly id: string;
    readonly profileStatus: 'active' | 'pending' | 'suspended' | 'deactivated';
    readonly deletedAt: Date | null;
  };
}

export interface LocalGrant {
  name: string;
  permissions: string[];
}

export interface IdentityResolver {
  activeGrants(userId: string): Promise<LocalGrant[]>;
  findBySubject(subject: string): Promise<readonly IdentityRecord[]>;
}
