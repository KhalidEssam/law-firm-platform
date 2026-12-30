import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { IdentityResolver } from '../../../core/application/auth/ports/identity-resolver.port';
import { PrismaService } from '../../../prisma/prisma.service';

@Injectable()
export class PrismaIdentityResolver implements IdentityResolver {
  constructor(
    @Inject(PrismaService) private readonly prisma: Prisma.TransactionClient,
  ) {}

  async findBySubject(subject: string, issuer: string) {
    // The JWT strategy accepts one issuer. providerUserId stores its full sub.
    // Include revoked links so they cannot be mistaken for first-time logins.
    const links = await this.prisma.userIdentity.findMany({
      where: { issuer: { in: [issuer, ''] }, providerUserId: subject },
      take: 2,
      select: {
        issuer: true,
        reviewState: true,
        linkedAt: true,
        restoredAt: true,
        deletedAt: true,
        user: { select: { id: true, profileStatus: true, deletedAt: true } },
      },
    });
    if (links.some((link) => link.issuer !== issuer))
      throw new ForbiddenException();
    return links;
  }
  async activeGrants(userId: string) {
    const assignments = await this.prisma.userRole.findMany({
      where: { userId, deletedAt: null, role: { deletedAt: null } },
      select: {
        role: {
          select: {
            name: true,
            permissions: {
              where: { deletedAt: null, permission: { deletedAt: null } },
              select: { permission: { select: { name: true } } },
            },
          },
        },
      },
    });
    return assignments.map(({ role }) => ({
      name: role.name,
      permissions: role.permissions.map(({ permission }) => permission.name),
    }));
  }
}
