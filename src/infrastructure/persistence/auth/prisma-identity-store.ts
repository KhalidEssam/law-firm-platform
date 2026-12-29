import { authIssuer } from '../../../config/auth0';
import {
  activeIdentity,
  primaryProjection,
} from '../../../core/application/auth/identity-policy';
import type { IdentityConfirmation } from '../../../core/application/auth/ports/identity-challenge.port';
import {
  consumeChallenge,
  lockIdentityOwner,
} from './prisma-identity-challenge-store';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { type AuthProvider, Prisma } from '@prisma/client';
import {
  IdentityStore,
  type ActiveIdentity,
  type IdentityChange,
} from '../../../core/application/auth/ports/identity-store.port';
import type { User } from '../../../core/domain/user/entities/user.entity';
import { PrismaService } from '../../../prisma/prisma.service';
import { PrismaUserRepository } from '../user/prisma-user.repository';

function activeLinks(db: Prisma.TransactionClient, userId: string) {
  return db.userIdentity.findMany({
    where: { userId, ...activeIdentity() },
    orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      linkedAt: true,
      provider: true,
      providerUserId: true,
      email: true,
      displayName: true,
      isPrimary: true,
      lastLoginAt: true,
      createdAt: true,
    },
  });
}

function onboardingConflict() {
  return new ConflictException(
    'Unable to complete sign-in. Use your original login method or contact support.',
  );
}

@Injectable()
export class PrismaIdentityStore implements IdentityStore {
  constructor(
    private readonly prisma: PrismaService,
    private readonly users: PrismaUserRepository,
  ) {}

  async findSubject(subject: string) {
    const links = await this.prisma.userIdentity.findMany({
      where: { issuer: { in: [authIssuer(), ''] }, providerUserId: subject },
      take: 2,
      include: { user: { include: primaryProjection() } },
    });
    if (!links.length) return null;
    if (
      links.length !== 1 ||
      !links[0].issuer ||
      !activeIdentity().reviewState.in.includes(links[0].reviewState) ||
      links[0].deletedAt ||
      links[0].linkedAt
    )
      throw new ForbiddenException();
    return this.users.mapToDomain(links[0].user);
  }

  async createAccount(user: User, provider: AuthProvider, subject: string) {
    const email = user.email.getValue();
    // A matching legacy identifier or email is a conflict, never proof of ownership.
    for (let attempt = 0; ; attempt++) {
      try {
        await this.prisma.$transaction(
          async (tx) => {
            const issuer = authIssuer();
            const reserved = await tx.legacyIdentityReservation.findFirst({
              where: { issuer: { in: ['', issuer] }, subject },
              select: { userId: true },
            });
            if (
              reserved ||
              (await tx.user.findFirst({
                where: { email: { equals: email, mode: 'insensitive' } },
                select: { id: true },
              }))
            )
              throw onboardingConflict();
            const role = await tx.role.findFirst({
              where: { name: 'user', deletedAt: null },
              select: { id: true },
            });
            if (!role)
              throw new ForbiddenException('Onboarding role unavailable');
            const created = await tx.user.create({
              data: {
                ...this.users.mapToPrismaCreate(user),
                roles: { create: { roleId: role.id } },
                identities: {
                  create: {
                    provider,
                    issuer,
                    providerUserId: subject,
                    email,
                    displayName: user.fullName,
                    isPrimary: true,
                    lastLoginAt: new Date(),
                  },
                },
              },
              select: { id: true },
            });
            await tx.auditLog.create({
              data: {
                userId: created.id,
                entityId: created.id,
                action: 'IDENTITY_ONBOARDED',
                details: { issuer, provider, role: 'user' },
              },
            });
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );
        return;
      } catch (error) {
        // Prisma exposes serialization failures differently at statement and commit time.
        const code =
          error instanceof Prisma.PrismaClientKnownRequestError
            ? error.code
            : undefined;
        const retryable =
          code === 'P2034' ||
          (error instanceof Error &&
            error.name === 'DriverAdapterError' &&
            error.message === 'TransactionWriteConflict');
        if (retryable && attempt < 2) continue;
        if (retryable || code === 'P2002') throw onboardingConflict();
        throw error;
      }
    }
  }

  listActive(userId: string) {
    return activeLinks(this.prisma, userId);
  }

  async changeActive(
    command: IdentityConfirmation,
    decide: (
      links: readonly ActiveIdentity[],
      proof: ActiveIdentity,
    ) => IdentityChange,
  ) {
    if (!command.challengeId)
      throw new ForbiddenException('Fresh authentication required');
    await this.prisma.$transaction(
      async (tx) => {
        const { userId, operation, targetIdentityId, initiatingSubject } =
          command;
        await lockIdentityOwner(tx, userId);
        const challenge = await consumeChallenge(tx, command);
        const links = await activeLinks(tx, userId);
        const proof = links.find(
          (link) =>
            link.id === challenge.proofIdentityId &&
            link.providerUserId === challenge.proofSubject,
        );
        if (
          !proof ||
          !links.some((link) => link.providerUserId === initiatingSubject) ||
          (operation === 'unlink'
            ? proof.id === targetIdentityId
            : proof.providerUserId !== initiatingSubject)
        )
          throw new ForbiddenException();
        const { primaryId, revokeId } = decide(links, proof);
        if (
          operation === 'unlink'
            ? revokeId !== targetIdentityId
            : revokeId !== undefined || primaryId !== targetIdentityId
        )
          throw new ForbiddenException();
        const primary = links.find((link) => link.id === primaryId);
        if (!primary || primaryId === revokeId)
          throw new NotFoundException('Identity not found');

        const surviving = revokeId ? proof : primary;
        if (
          surviving.linkedAt &&
          surviving.providerUserId !== initiatingSubject
        )
          throw new ForbiddenException(
            'Sign in with the new login before relying on it',
          );
        if (revokeId) {
          const revoked = await tx.userIdentity.update({
            where: {
              id: revokeId,
              userId,
              issuer: authIssuer(),
              deletedAt: null,
            },
            data: { deletedAt: new Date(), isPrimary: false },
            select: { deletedAt: true, provider: true },
          });
          await tx.auditLog.create({
            data: {
              userId,
              action: 'IDENTITY_UNLINKED',
              entityId: revokeId,
              details: {
                challengeId: command.challengeId,
                provider: revoked.provider,
                revokedAt: revoked.deletedAt!.toISOString(),
              },
            },
            select: { id: true },
          });
        }
        if (!primary.isPrimary) {
          await tx.userIdentity.updateMany({
            where: {
              userId,
              issuer: authIssuer(),
              deletedAt: null,
              isPrimary: true,
            },
            data: { isPrimary: false },
          });
          await tx.userIdentity.update({
            where: {
              id: primary.id,
              userId,
              issuer: authIssuer(),
              deletedAt: null,
            },
            data: { isPrimary: true },
          });
        }
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
}
