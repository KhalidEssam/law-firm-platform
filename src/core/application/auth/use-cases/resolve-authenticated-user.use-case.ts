import { eligibleIdentity } from '../identity-policy';
import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import type {
  RequestPrincipal,
  VerifiedIdentity,
} from '../../../../auth/types/authenticated-user.types';
import {
  IDENTITY_RESOLVER,
  type IdentityResolver,
} from '../ports/identity-resolver.port';

@Injectable()
export class ResolveAuthenticatedUserUseCase {
  constructor(
    @Inject(IDENTITY_RESOLVER) private readonly identities: IdentityResolver,
  ) {}

  async execute(identity: VerifiedIdentity): Promise<RequestPrincipal> {
    const links = await this.identities.findBySubject(identity.sub);
    if (!links.length) return { ...identity, status: 'unlinked' };

    // Never guess between conflicting mappings or fall back to email/auth0Id.
    const { user, deletedAt } = links[0];
    const status = user.profileStatus;
    if (
      links.length !== 1 ||
      !eligibleIdentity.reviewState.in.includes(links[0].reviewState) ||
      deletedAt ||
      user.deletedAt ||
      !user.id.trim() ||
      (status !== 'active' && status !== 'pending')
    ) {
      throw new ForbiddenException();
    }

    const { linkedAt, restoredAt } = links[0];
    if (restoredAt) {
      // A newly minted JWT can still originate from a pre-revocation session.
      // Exclude the full five-second clock tolerance used by OIDC verification.
      const cutoff = restoredAt.getTime() + 5000;
      const now = Date.now();
      const afterRestore = (seconds: number | undefined): seconds is number =>
        typeof seconds === 'number' &&
        Number.isSafeInteger(seconds) &&
        seconds * 1000 > cutoff &&
        seconds * 1000 <= now;
      if (
        !linkedAt ||
        !afterRestore(identity.sessionStartedAt) ||
        !afterRestore(identity.loginAt) ||
        !afterRestore(identity.issuedAt) ||
        identity.sessionStartedAt > identity.issuedAt ||
        identity.loginAt > identity.issuedAt
      )
        throw new ForbiddenException(
          'Start a new session with the restored login',
        );
    }
    if (linkedAt) {
      // Newly linked subjects may have existing tokens, roles or permissions
      // from outside this account. Never union those grants with local access.
      const login = identity.loginAt;
      if (
        status !== 'active' ||
        typeof login !== 'number' ||
        !Number.isSafeInteger(login) ||
        login * 1000 <= linkedAt.getTime() ||
        login * 1000 > Date.now() + 5000
      )
        throw new ForbiddenException(
          'Sign in again with the connected account',
        );
      const grants = await this.identities.activeGrants(user.id);
      const effective = grants.filter((grant) =>
        identity.roles.includes(grant.name.replace(/_/g, ' ')),
      );
      const roles = effective.map((grant) => grant.name.replace(/_/g, ' '));
      if (!roles.includes('user'))
        throw new ForbiddenException('Account permissions require review');
      const allowed = new Set(effective.flatMap((grant) => grant.permissions));
      return {
        ...identity,
        userId: user.id,
        status,
        roles,
        permissions: identity.permissions.filter((permission) =>
          allowed.has(permission),
        ),
      };
    }
    return { ...identity, userId: user.id, status };
  }
}
