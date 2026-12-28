import {
  Injectable,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import type { AuthorizationActor } from '../../../core/application/auth/authorization-actor';
import { ProviderOrganizationAccessPolicy as Policy } from '../../../core/application/provider/provider-organization.policy';

export type Tx = Prisma.TransactionClient;
export const visibleProvider = {
  isActive: true,
  verificationStatus: 'approved',
  deletedAt: null,
} as const;
export const currentCredential = (now: Date) => ({
  revokedAt: null,
  expiresAt: { gt: now },
});
export function present<T>(row: T | null): T {
  if (!row) throw new NotFoundException();
  return row;
}
export function changes(dto: object) {
  if (Object.values(dto).every((v) => v === undefined))
    throw new BadRequestException('Missing changes');
}

export async function organization(
  tx: Tx,
  actor: AuthorizationActor,
  id: string,
  mode: Parameters<typeof Policy.scope>[2] = 'manage',
) {
  // All organization writes acquire locks in the same order, including revocation.
  await tx.$queryRaw`SELECT id FROM "ProviderProfile" WHERE id=${id} FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM "ProviderUser" WHERE "providerId"=${id} AND "userId"=${actor.userId} FOR SHARE`;
  const org = present(
    await tx.providerProfile.findUnique({
      where: { id },
      select: {
        userId: true,
        verificationStatus: true,
        isActive: true,
        deletedAt: true,
        users: {
          where: { userId: actor.userId },
          select: { role: true, isActive: true, deletedAt: true },
        },
      },
    }),
  );
  return {
    owner: org.userId,
    status: org.verificationStatus,
    scope: Policy.scope(actor, org, mode),
  };
}

@Injectable()
export class OrganizationTransaction {
  constructor(private readonly db: PrismaService) {}
  async run<T>(
    actor: AuthorizationActor,
    roles: string[],
    permission: string,
    work: (tx: Tx, authorized: AuthorizationActor) => Promise<T>,
    audit = true,
  ): Promise<T> {
    Policy.require(actor, roles, permission);
    const claimed = roles
      .filter((r) => actor.roles.includes(r))
      .map((r) => r.replaceAll(' ', '_'));
    try {
      return await this.db.$transaction(
        async (tx) => {
          const active = await tx.$queryRaw<{ name: string }[]>`
 SELECT r.name FROM "User" u
 JOIN "UserRole" ur ON ur."userId"=u.id
 JOIN "Role" r ON r.id=ur."roleId"
 JOIN "RolePermission" rp ON rp."roleId"=r.id
 JOIN "Permission" p ON p.id=rp."permissionId"
 WHERE u.id=${actor.userId} AND u."deletedAt" IS NULL AND u."profileStatus"='active'
 AND r.name IN (${Prisma.join(claimed)}) AND p.name=${permission}
 AND ur."deletedAt" IS NULL AND r."deletedAt" IS NULL AND rp."deletedAt" IS NULL AND p."deletedAt" IS NULL
 FOR SHARE OF u,ur,r,rp,p`;
          if (!active.length) throw new ForbiddenException();
          // A dual-role actor cannot borrow an owner's grant to exercise a revoked manager grant.
          const result = await work(tx, {
            ...actor,
            roles: active.map((r) => r.name.replaceAll('_', ' ')),
          });
          if (audit) {
            const target = result as { id: string; providerId?: string };
            await tx.auditLog.create({
              data: {
                userId: actor.userId,
                action: permission,
                entityId: target.id,
                details: target.providerId
                  ? { providerId: target.providerId }
                  : undefined,
              },
            });
          }
          return result;
        },
        { isolationLevel: 'Serializable' },
      );
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError) {
        if (
          ['P2002', 'P2003', 'P2034'].includes(e.code) ||
          (e.code === 'P2010' &&
            ['40001', '40P01'].includes(String(e.meta?.code)))
        )
          throw new ConflictException('Conflicting organization state');
        if (e.code === 'P2025') throw new NotFoundException();
      }
      throw e;
    }
  }
}
