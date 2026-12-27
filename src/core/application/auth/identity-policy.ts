import type { IdentityReviewState } from '@prisma/client';

// A held or unreviewed association reserves its subject but cannot authorize use.
export const eligibleIdentity = {
  reviewState: { in: ['current', 'reviewed'] as IdentityReviewState[] },
};

export const activeIdentity = { ...eligibleIdentity, deletedAt: null };

// Deprecated response fields derive only from the active primary.
export const primaryProjection = {
  identities: {
    where: { ...activeIdentity, isPrimary: true },
    select: { providerUserId: true },
    take: 1,
  },
};
