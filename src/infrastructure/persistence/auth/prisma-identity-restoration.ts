import { authIssuer } from '../../../config/auth0';
import {
  activeIdentity,
  eligibleIdentity,
} from '../../../core/application/auth/identity-policy';
import { ForbiddenException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  PROOF_TTL,
  type IdentitySession,
} from '../../../core/application/auth/ports/identity-challenge.port';
import {
  identityConflict,
  requireLocalUserGrant,
  recordIdentityChange,
} from './prisma-explicit-link';

// Caller locks the active account in each transaction. Only the first transition
// authorizes a remote request. The second repeats all checks after the network gap.
export async function claimRestoration(
  tx: Prisma.TransactionClient,
  actor: IdentitySession,
  id: string,
  phase: 'reserve' | 'complete',
) {
  const { userId, initiatingSubject, sessionHash, issuer } = actor;
  if (issuer !== authIssuer()) throw new ForbiddenException();
  const now = new Date();
  const fresh = { gt: new Date(now.getTime() - PROOF_TTL) };
  const [proof] = await tx.identityChallenge.updateManyAndReturn({
    where: {
      id,
      userId,
      initiatingSubject,
      sessionHash,
      issuer,
      proofSubject: initiatingSubject,
      operation: 'relink',
      status: 'verified',
      expiresAt: { gt: now },
      verifiedAt: fresh,
      candidateVerifiedAt: fresh,
      revocationStartedAt: phase === 'reserve' ? null : { not: null },
    },
    data:
      phase === 'reserve'
        ? { revocationStartedAt: now }
        : { status: 'consumed', consumedAt: now },
    select: {
      id: true,
      proofIdentityId: true,
      targetIdentityId: true,
      requestedProvider: true,
      revokedAt: true,
      revokedSubject: true,
      candidateSubject: true,
      createdAt: true,
    },
  });
  if (
    !proof?.revokedAt ||
    !proof.revokedSubject ||
    !proof.targetIdentityId ||
    !proof.requestedProvider ||
    proof.candidateSubject !== proof.revokedSubject ||
    proof.revokedSubject === initiatingSubject
  )
    throw new ForbiddenException('Both logins must be verified');
  await requireLocalUserGrant(tx, userId);
  const source = await tx.userIdentity.findFirst({
    where: {
      id: proof.proofIdentityId,
      userId,
      providerUserId: initiatingSubject,
      ...activeIdentity(),
      OR: [{ linkedAt: null }, { linkedAt: { lte: proof.createdAt } }],
    },
    select: { user: { select: { email: true, emailVerified: true } } },
  });
  if (
    !source ||
    !(await tx.userIdentity.findFirst({
      where: { userId, ...activeIdentity(), isPrimary: true },
      select: { id: true },
    }))
  )
    throw new ForbiddenException();

  const target = {
    id: proof.targetIdentityId,
    userId,
    provider: proof.requestedProvider,
    providerUserId: proof.revokedSubject,
    issuer: authIssuer(),
    ...eligibleIdentity,
    deletedAt: proof.revokedAt,
    isPrimary: false,
  };
  const prior = await tx.userIdentity.findFirst({
    where: target,
    select: { linkedAt: true },
  });
  const legacy = await tx.legacyIdentityReservation.findFirst({
    where: {
      issuer: { in: ['', authIssuer()] },
      subject: target.providerUserId,
    },
    select: { userId: true },
  });
  if (!prior || (legacy && legacy.userId !== userId)) throw identityConflict();
  return { target, prior, proof, owner: source.user };
}

export async function restoreIdentity(
  tx: Prisma.TransactionClient,
  actor: IdentitySession,
  id: string,
) {
  const { target, prior, proof, owner } = await claimRestoration(
    tx,
    actor,
    id,
    'complete',
  );
  const restoredAt = new Date();
  const identity = await tx.userIdentity.update({
    where: target,
    data: {
      deletedAt: null,
      isPrimary: false,
      linkedAt: restoredAt,
      restoredAt,
    },
    select: { id: true, provider: true, isPrimary: true },
  });
  return recordIdentityChange(tx, actor.userId, identity, proof, owner, {
    revokedAt: target.deletedAt.toISOString(),
    previousLinkedAt: prior.linkedAt?.toISOString() ?? null,
    restoredAt: restoredAt.toISOString(),
  });
}
