import type { IdentityConfirmation } from './identity-challenge.port';
import type { AuthProvider } from '@prisma/client';
import type { User } from '../../../domain/user/entities/user.entity';

export interface ActiveIdentity {
  id: string;
  provider: AuthProvider;
  providerUserId: string;
  email: string | null;
  displayName: string | null;
  isPrimary: boolean;
  linkedAt: Date | null;
  lastLoginAt: Date | null;
  createdAt: Date;
}

export interface IdentityChange {
  primaryId: string;
  revokeId?: string;
}

export abstract class IdentityStore {
  // Rejects revoked subjects. Only an unknown subject can start onboarding.
  abstract findSubject(subject: string): Promise<User | null>;
  abstract createAccount(
    user: User,
    provider: AuthProvider,
    subject: string,
  ): Promise<void>;
  abstract listActive(userId: string): Promise<ActiveIdentity[]>;
  // Run the policy against the locked, current snapshot, ordered primary first.
  abstract changeActive(
    command: IdentityConfirmation,
    decide: (
      links: readonly ActiveIdentity[],
      proof: ActiveIdentity,
    ) => IdentityChange,
  ): Promise<void>;
}
