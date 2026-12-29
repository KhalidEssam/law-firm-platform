import { authIssuer } from '../../../config/auth0';
import { activeIdentity } from '../../../core/application/auth/identity-policy';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { AuthProvider, Prisma } from '@prisma/client';
import type { IdentitySession } from '../../../core/application/auth/ports/identity-challenge.port';

export async function requireLocalUserGrant(
  tx: Prisma.TransactionClient,
  userId: string,
) {
  const grant = await tx.userRole.findFirst({
    where: { userId, deletedAt: null, role: { name: 'user', deletedAt: null } },
    select: { roleId: true },
  });
  if (!grant)
    throw new ForbiddenException('Account permissions require review');
}

export function identityConflict() {
  // The same response covers existing ownership, revoked links and legacy reservations.
  return new ConflictException('This login method cannot be connected');
}

export function linkAlert(provider: AuthProvider, restored = false) {
  return {
    type: restored ? 'IDENTITY_RELINKED' : 'IDENTITY_LINKED',
    title: restored
      ? 'A login method was restored'
      : 'A new login method was connected',
    message:
      (restored ? 'A login method (' : 'A new login method (') +
      provider +
      (restored
        ? ') was restored on your account.'
        : ') was connected to your account.') +
      ' If you did not authorize this change, secure your account and contact support immediately.',
  };
}

// Called with the user locked, after claiming the two proofs in the same transaction.
export async function persistExplicitLink(
  tx: Prisma.TransactionClient,
  actor: IdentitySession,
  proof: {
    id: string;
    proofIdentityId: string;
    candidateSubject: string | null;
    requestedProvider: AuthProvider | null;
    candidateHint: string | null;
  },
) {
  const { userId } = actor;
  const { candidateSubject: subject, requestedProvider: provider } = proof;
  if (
    actor.issuer !== authIssuer() ||
    !subject ||
    !provider ||
    subject === actor.initiatingSubject
  )
    throw new ForbiddenException();
  await requireLocalUserGrant(tx, userId);
  const source = await tx.userIdentity.findFirst({
    where: {
      id: proof.proofIdentityId,
      providerUserId: actor.initiatingSubject,
      userId,
      ...activeIdentity(),
    },
    select: { user: { select: { email: true, emailVerified: true } } },
  });
  if (!source) throw new ForbiddenException();
  const claimed = await tx.userIdentity.findFirst({
    where: { issuer: { in: [authIssuer(), ''] }, providerUserId: subject },
    select: { id: true },
  });
  const legacy = await tx.legacyIdentityReservation.findFirst({
    where: { issuer: { in: ['', authIssuer()] }, subject },
    select: { userId: true },
  });
  if (claimed || legacy) throw identityConflict();
  // Preserve the primary, all memberships and all grants. No token roles are copied.
  const identity = await tx.userIdentity.create({
    data: {
      userId,
      provider,
      issuer: actor.issuer,
      providerUserId: subject,
      isPrimary: false,
      linkedAt: new Date(),
      displayName: proof.candidateHint,
    },
    select: { id: true, provider: true, isPrimary: true },
  });
  return recordIdentityChange(tx, userId, identity, proof, source.user);
}

export async function recordIdentityChange(
  tx: Prisma.TransactionClient,
  userId: string,
  identity: { id: string; provider: AuthProvider; isPrimary: boolean },
  proof: { id: string; proofIdentityId: string },
  owner: { email: string; emailVerified: boolean },
  history?: {
    revokedAt: string;
    previousLinkedAt: string | null;
    restoredAt: string;
  },
) {
  const { provider } = identity;
  const alert = linkAlert(provider, !!history);
  await tx.auditLog.create({
    data: {
      userId,
      action: alert.type,
      entityId: identity.id,
      details: {
        provider,
        ...history,
        challengeId: proof.id,
        sourceIdentityId: proof.proofIdentityId,
      },
    },
    select: { id: true },
  });
  await tx.notification.create({
    data: { userId, ...alert },
    select: { id: true },
  });
  if (owner.emailVerified) {
    await tx.identityLinkNotice.create({
      data: {
        identityId: identity.id,
        restored: !!history,
        recipient: owner.email,
      },
    });
  }
  return identity;
}
