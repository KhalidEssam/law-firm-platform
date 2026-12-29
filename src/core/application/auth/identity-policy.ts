import { authIssuer } from '../../../config/auth0';
import type { IdentityReviewState } from '@prisma/client';

// A held or unreviewed association reserves its subject but cannot authorize use.
export const eligibleIdentity = {
  reviewState: { in: ['current', 'reviewed'] as IdentityReviewState[] },
};

export function activeIdentity() {
  return { issuer: authIssuer(), ...eligibleIdentity, deletedAt: null };
}

// Deprecated response fields derive only from the active primary.
export function primaryProjection() {
  return {
    identities: {
      where: { ...activeIdentity(), isPrimary: true },
      select: { providerUserId: true },
      take: 1,
    },
  };
}
