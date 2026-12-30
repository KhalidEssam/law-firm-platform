import {
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { authIssuer } from '../../config/auth0';
import {
  IdentitySessionRevoker,
  type IdentitySession,
} from '../../core/application/auth/ports/identity-challenge.port';
import { sessionMode } from './session.config';

// The database also advances identity epochs in the same commit as restoration.
// This precondition never promises provider-wide logout.
@Injectable()
export class LocalRevoker extends IdentitySessionRevoker {
  constructor(private readonly db: PrismaService) {
    super();
  }
  assertConfigured(issuer: string) {
    if (!sessionMode || issuer !== authIssuer())
      throw new ServiceUnavailableException();
  }
  async revoke(issuer: string, subject: string) {
    this.assertConfigured(issuer);
    await this.db.$transaction(async (tx) => {
      const target = await tx.userIdentity.findFirst({
        where: { issuer, providerUserId: subject, deletedAt: { not: null } },
        select: { id: true },
      });
      if (!target) throw new ForbiddenException();
      const rows = await tx.applicationSession.updateManyAndReturn({
        where: { identityId: target.id, revokedAt: null },
        data: { revokedAt: new Date(), revocationReason: 'relink' },
        select: { id: true },
      });
      if (rows.length)
        await tx.sessionEvent.createMany({
          data: rows.map((row) => ({ sessionId: row.id, kind: 'relink' })),
        });
    });
  }
}

// Called under the existing account lock at the actual identity write.
export async function requireCurrentCredential(
  tx: Prisma.TransactionClient,
  actor: IdentitySession,
) {
  if (!sessionMode) return;
  const now = new Date();
  const proof = await tx.sessionCredential.findFirst({
    where: {
      digest: actor.sessionHash,
      consumedAt: null,
      session: {
        subject: actor.initiatingSubject,
        userId: actor.userId,
        issuer: actor.issuer,
        revokedAt: null,
        idleExpiresAt: { gt: now },
        absoluteExpiresAt: { gt: now },
      },
    },
  });
  if (!proof) throw new ForbiddenException();
}
