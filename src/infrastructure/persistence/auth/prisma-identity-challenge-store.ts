import { authIssuer } from '../../../config/auth0';
import { requireCurrentCredential } from '../../../auth/sessions/local-revoker';
import {
  activeIdentity,
  eligibleIdentity,
} from '../../../core/application/auth/identity-policy';
import {
  claimRestoration,
  restoreIdentity,
} from './prisma-identity-restoration';
import {
  requireLocalUserGrant,
  identityConflict,
  persistExplicitLink,
} from './prisma-explicit-link';
import type { AuthProvider } from '@prisma/client';
import {
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Prisma, type IdentityChallengeStatus } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import {
  IdentityChallengeStore,
  PROOF_TTL,
  type IdentitySession,
  type IdentityConfirmation,
  type NewChallenge,
  type CandidateProof,
} from '../../../core/application/auth/ports/identity-challenge.port';

const open: IdentityChallengeStatus[] = ['pending', 'verifying', 'verified'];
const view = {
  id: true,
  operation: true,
  requestedProvider: true,
  candidateStartedAt: true,
  candidateHint: true,
  targetIdentityId: true,
  proofIdentityId: true,
  status: true,
  expiresAt: true,
} as const;

export async function lockIdentityOwner(
  tx: Prisma.TransactionClient,
  userId: string,
) {
  const owners = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "User"
    WHERE "id" = ${userId} AND "deletedAt" IS NULL AND "profileStatus" = 'active' FOR UPDATE`;
  if (!owners.length) throw new ForbiddenException();
}

function session({
  userId,
  issuer,
  initiatingSubject,
  sessionHash,
}: IdentitySession) {
  if (issuer !== authIssuer()) throw new ForbiddenException();
  return { userId, issuer, initiatingSubject, sessionHash };
}

// The caller holds the account lock. A failed mutation rolls back consumption.
export async function consumeChallenge(
  tx: Prisma.TransactionClient,
  command: IdentityConfirmation,
) {
  const { challengeId: id, operation, targetIdentityId } = command;
  await requireCurrentCredential(tx, command);
  const now = new Date();
  const where = {
    id,
    ...session(command),
    operation,
    targetIdentityId,
    status: 'verified' as const,
    expiresAt: { gt: now },
    verifiedAt: { gt: new Date(now.getTime() - PROOF_TTL) },
  };
  const result = await tx.identityChallenge.updateMany({
    where,
    data: { status: 'consumed', consumedAt: now },
  });
  if (result.count !== 1)
    throw new ForbiddenException('Fresh authentication required');
  return tx.identityChallenge.findUniqueOrThrow({
    where: { id },
    select: { proofIdentityId: true, proofSubject: true },
  });
}

@Injectable()
export class PrismaIdentityChallengeStore extends IdentityChallengeStore {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async listRevoked(userId: string) {
    const records = await this.prisma.userIdentity.findMany({
      where: {
        userId,
        issuer: authIssuer(),
        ...eligibleIdentity,
        deletedAt: { not: null },
        isPrimary: false,
        user: { deletedAt: null, profileStatus: 'active' },
      },
      orderBy: { deletedAt: 'desc' },
      select: {
        id: true,
        provider: true,
        providerUserId: true,
        deletedAt: true,
      },
    });
    return records.map(({ id, provider, providerUserId, deletedAt }) => {
      const suffix = providerUserId.split('|').at(-1)!;
      return {
        id,
        provider,
        revokedAt: deletedAt!,
        hint: '***' + (suffix.length > 4 ? suffix.slice(-4) : ''),
      };
    });
  }

  begin(input: NewChallenge) {
    return this.prisma.$transaction(
      async (tx) => {
        const { userId } = input;
        if (input.issuer !== authIssuer()) throw new ForbiddenException();
        await lockIdentityOwner(tx, userId);
        const now = new Date();
        const window = {
          issuer: input.issuer,
          userId,
          createdAt: { gte: new Date(now.getTime() - 15 * 60_000) },
        };
        // A failed exchange burns the entire challenge. Count across new challenges.
        if (
          (await tx.identityChallenge.count({ where: window })) >= 5 ||
          (await tx.identityChallenge.count({
            where: { ...window, status: 'failed' },
          })) >= 3
        ) {
          throw new HttpException(
            'Too many verification attempts',
            HttpStatus.TOO_MANY_REQUESTS,
          );
        }
        const active = { issuer: input.issuer, userId, status: { in: open } };
        await tx.identityChallenge.updateMany({
          where: {
            ...active,
            OR: [
              { expiresAt: { lte: now } },
              { verifiedAt: { lte: new Date(now.getTime() - PROOF_TTL) } },
            ],
          },
          data: { status: 'expired' },
        });
        if (
          await tx.identityChallenge.findFirst({
            where: active,
            select: { id: true },
          })
        )
          throw new ConflictException(
            'An identity change is already in progress',
          );
        const links = await tx.userIdentity.findMany({
          where: { userId, ...activeIdentity() },
          select: { id: true, providerUserId: true, linkedAt: true },
        });
        if (
          (input.operation !== 'link' &&
            input.operation !== 'relink' &&
            !links.some((l) => l.id === input.targetIdentityId)) ||
          !links.some((l) => l.providerUserId === input.initiatingSubject) ||
          !links.some(
            (l) =>
              l.id === input.proofIdentityId &&
              l.providerUserId === input.proofSubject,
          )
        )
          throw new ForbiddenException();
        if (input.operation === 'relink') {
          await requireLocalUserGrant(tx, userId);
          if (!input.targetIdentityId)
            throw new NotFoundException('Identity not found');
          const revoked = await tx.userIdentity.findFirst({
            where: {
              id: input.targetIdentityId,
              userId,
              isPrimary: false,
              issuer: authIssuer(),
              ...eligibleIdentity,
              deletedAt: { not: null },
            },
            select: { provider: true, providerUserId: true, deletedAt: true },
          });
          if (!revoked) throw new NotFoundException('Identity not found');
          return tx.identityChallenge.create({
            data: {
              ...input,
              requestedProvider: revoked.provider,
              revokedAt: revoked.deletedAt,
              revokedSubject: revoked.providerUserId,
            },
            select: view,
          });
        }
        if (input.operation === 'link') await requireLocalUserGrant(tx, userId);
        else {
          const requiredId =
            input.operation === 'unlink'
              ? input.proofIdentityId
              : input.targetIdentityId;
          const surviving = links.find((link) => link.id === requiredId);
          if (
            surviving?.linkedAt &&
            surviving.providerUserId !== input.initiatingSubject
          )
            throw new ForbiddenException(
              'Sign in with the new login before relying on it',
            );
        }
        return tx.identityChallenge.create({ data: input, select: view });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  async claim(stateHash: string, browserHash: string) {
    const result = await this.prisma.identityChallenge.updateManyAndReturn({
      where: {
        issuer: authIssuer(),
        stateHash,
        browserHash,
        OR: [
          { verifiedAt: null },
          { verifiedAt: { gt: new Date(Date.now() - PROOF_TTL) } },
        ],
        status: 'pending',
        expiresAt: { gt: new Date() },
      },
      data: { status: 'verifying' },
      select: {
        id: true,
        issuer: true,
        proofSubject: true,
        revokedSubject: true,
        requestedProvider: true,
        candidateStartedAt: true,
        connection: true,
        createdAt: true,
      },
    });
    if (result.length !== 1)
      throw new ForbiddenException('Invalid verification request');
    return result[0];
  }

  async finish(
    id: string,
    verifiedAt: Date | null,
    candidate?: CandidateProof,
  ) {
    const now = new Date();
    const validUntil = verifiedAt && new Date(verifiedAt.getTime() + PROOF_TTL);
    const ready = validUntil && validUntil > now;
    const result = await this.prisma.identityChallenge.updateMany({
      where: {
        id,
        issuer: authIssuer(),
        status: 'verifying',
        expiresAt: { gt: now },
        ...(candidate
          ? {
              operation: { in: ['link', 'relink'] },
              candidateStartedAt: { not: null },
              verifiedAt: { gt: new Date(now.getTime() - PROOF_TTL) },
            }
          : {}),
      },
      data: !ready
        ? { status: 'failed' }
        : candidate
          ? {
              status: 'verified',
              candidateSubject: candidate.subject,
              candidateHint: candidate.hint,
              candidateVerifiedAt: verifiedAt,
            }
          : { status: 'verified', verifiedAt },
    });
    if (result.count !== 1 || (verifiedAt && !ready))
      throw new ForbiddenException('Identity verification failed');
  }

  async startCandidate(
    actor: IdentitySession,
    id: string,
    provider: AuthProvider,
    params: { stateHash: string; browserHash: string; connection: string },
  ) {
    const now = new Date();
    // Only the original session can rotate both secrets and start leg two.
    const [result] = await this.prisma.identityChallenge.updateManyAndReturn({
      where: {
        id,
        ...session(actor),
        operation: { in: ['link', 'relink'] },
        requestedProvider: provider,
        candidateStartedAt: null,
        status: 'verified',
        expiresAt: { gt: now },
        verifiedAt: { gt: new Date(now.getTime() - PROOF_TTL) },
      },
      data: { ...params, candidateStartedAt: now, status: 'pending' },
      select: view,
    });
    if (!result)
      throw new ForbiddenException('Verify your current login first');
    return result;
  }

  reserveRelink(actor: IdentitySession, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockIdentityOwner(tx, actor.userId);
      await requireCurrentCredential(tx, actor);
      const { target } = await claimRestoration(tx, actor, id, 'reserve');
      return target.providerUserId;
    });
  }

  completeRelink(actor: IdentitySession, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockIdentityOwner(tx, actor.userId);
      await requireCurrentCredential(tx, actor);
      return restoreIdentity(tx, actor, id);
    });
  }

  async failRelink(actor: IdentitySession, id: string) {
    await this.prisma.identityChallenge.updateMany({
      where: {
        id,
        ...session(actor),
        operation: 'relink',
        status: 'verified',
        revocationStartedAt: { not: null },
      },
      data: { status: 'failed' },
    });
  }

  async confirmLink(actor: IdentitySession, id: string) {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          await lockIdentityOwner(tx, actor.userId);
          await requireCurrentCredential(tx, actor);
          const now = new Date();
          const fresh = { gt: new Date(now.getTime() - PROOF_TTL) };
          const [proof] = await tx.identityChallenge.updateManyAndReturn({
            where: {
              id,
              ...session(actor),
              operation: 'link',
              status: 'verified',
              expiresAt: { gt: now },
              verifiedAt: fresh,
              candidateVerifiedAt: fresh,
              candidateStartedAt: { not: null },
              candidateSubject: { not: null },
            },
            data: { status: 'consumed', consumedAt: now },
            select: {
              id: true,
              proofIdentityId: true,
              candidateSubject: true,
              requestedProvider: true,
              candidateHint: true,
            },
          });
          if (!proof)
            throw new ForbiddenException('Both logins must be verified');
          return persistExplicitLink(tx, actor, proof);
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        throw identityConflict();
      throw error;
    }
  }

  async status(actor: IdentitySession, id: string) {
    const challenge = await this.prisma.identityChallenge.findFirst({
      where: { id, ...session(actor) },
      select: {
        ...view,
        revocationStartedAt: true,
        verifiedAt: true,
        candidateVerifiedAt: true,
      },
    });
    if (!challenge) throw new NotFoundException('Challenge not found');
    const {
      verifiedAt,
      candidateVerifiedAt,
      revocationStartedAt,
      ...response
    } = challenge;
    if (verifiedAt)
      response.expiresAt = new Date(
        Math.min(
          response.expiresAt.getTime(),
          verifiedAt.getTime() + PROOF_TTL,
          candidateVerifiedAt
            ? candidateVerifiedAt.getTime() + PROOF_TTL
            : Infinity,
        ),
      );
    if (
      open.includes(response.status) &&
      response.expiresAt.getTime() <= Date.now()
    )
      response.status = 'expired';
    if (
      (response.operation === 'link' || response.operation === 'relink') &&
      response.status === 'verified' &&
      !revocationStartedAt
    ) {
      return {
        ...response,
        nextAction: candidateVerifiedAt
          ? ('confirm' as const)
          : ('verify_provider' as const),
      };
    }
    return response;
  }

  async cancel(actor: IdentitySession, id: string) {
    const result = await this.prisma.identityChallenge.updateMany({
      where: {
        id,
        ...session(actor),
        revocationStartedAt: null,
        status: { in: open },
      },
      data: { status: 'cancelled' },
    });
    if (!result.count) throw new NotFoundException('Challenge not found');
  }

  @Cron('0 3 * * *')
  async purgeExpired() {
    await this.prisma.identityChallenge.deleteMany({
      where: {
        issuer: authIssuer(),
        expiresAt: { lt: new Date(Date.now() - 86400000) },
      },
    });
  }
}
