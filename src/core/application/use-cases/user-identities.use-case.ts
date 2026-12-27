import type { IdentitySession } from '../auth/ports/identity-challenge.port';
import {
  Injectable,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { AuthProvider } from '@prisma/client';
import {
  IdentityStore,
  type ActiveIdentity,
} from '../auth/ports/identity-store.port';

export type UserIdentityDto = ActiveIdentity;

@Injectable()
export class GetUserIdentitiesUseCase {
  constructor(private readonly identities: IdentityStore) {}

  execute(userId: string): Promise<UserIdentityDto[]> {
    return this.identities.listActive(userId);
  }
}

@Injectable()
export class SetPrimaryIdentityUseCase {
  constructor(private readonly identities: IdentityStore) {}

  execute(
    actor: IdentitySession,
    identityId: string,
    challengeId: string,
  ): Promise<void> {
    return this.identities.changeActive(
      {
        ...actor,
        operation: 'set_primary',
        targetIdentityId: identityId,
        challengeId,
      },
      () => ({
        primaryId: identityId,
      }),
    );
  }
}

@Injectable()
export class UnlinkIdentityUseCase {
  constructor(private readonly identities: IdentityStore) {}

  execute(
    actor: IdentitySession,
    identityId: string,
    challengeId: string,
  ): Promise<void> {
    return this.identities.changeActive(
      {
        ...actor,
        operation: 'unlink',
        targetIdentityId: identityId,
        challengeId,
      },
      (links, proof) => {
        if (!links.some((link) => link.id === identityId))
          throw new NotFoundException('Identity not found');
        if (links.length < 2)
          throw new ConflictException('Keep at least one login method.');
        const current = links.find((link) => link.isPrimary);
        return {
          revokeId: identityId,
          primaryId:
            current && current.id !== identityId ? current.id : proof.id,
        };
      },
    );
  }
}

/**
 * Helper function to get a friendly provider name
 */
export function getProviderDisplayName(provider: AuthProvider): string {
  const displayNames: Record<AuthProvider, string> = {
    [AuthProvider.auth0]: 'Email & Password',
    [AuthProvider.google_oauth2]: 'Google',
    [AuthProvider.facebook]: 'Facebook',
    [AuthProvider.apple]: 'Apple',
    [AuthProvider.microsoft]: 'Microsoft',
    [AuthProvider.twitter]: 'Twitter/X',
    [AuthProvider.github]: 'GitHub',
    [AuthProvider.linkedin]: 'LinkedIn',
    [AuthProvider.phone]: 'Phone Number',
    [AuthProvider.email]: 'Magic Link',
  };

  return displayNames[provider] || provider;
}
