import { authIssuer } from '../../../config/auth0';
import {
  BadRequestException,
  Inject,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { ROLE_PROVIDER, type IRoleProvider } from '../../../auth/role.provider';
import {
  Role,
  canonicalRole,
  type RoleName,
} from '../../../authorization/catalog';
import {
  humanRole,
  requireOperator,
  compareRoles,
  type RoleOperation,
} from '../../../authorization/role-policy';
import type { AuthorizationActor } from './authorization-actor';
import { activeIdentity, eligibleIdentity } from './identity-policy';
import { GetUserRolesUseCase } from '../use-cases/user-role-management.use-case';

@Injectable()
export class AuthRoleService {
  constructor(
    private readonly db: PrismaService,
    @Inject(ROLE_PROVIDER) private readonly external: IRoleProvider,
  ) {}

  async listRoles() {
    const rows = await this.db.role.findMany({
      where: { deletedAt: null },
      orderBy: { name: 'asc' },
    });
    return rows
      .filter((r) => canonicalRole(r.name) === r.name && r.name !== Role.SYSTEM)
      .map((r) => r.name);
  }

  // Compatibility adapter for the historical external-subject endpoint.
  async assignRole(actor: AuthorizationActor, subject: string, value: string) {
    const links = await this.db.userIdentity.findMany({
      where: { issuer: authIssuer(), providerUserId: subject },
      take: 2,
      select: {
        deletedAt: true,
        reviewState: true,
        user: { select: { id: true, deletedAt: true } },
      },
    });
    const link = links[0];
    if (
      links.length !== 1 ||
      link.deletedAt ||
      !eligibleIdentity.reviewState.in.includes(link.reviewState) ||
      link.user.deletedAt
    )
      throw new NotFoundException('Linked identity not found');
    requireOperator(actor, link.user.id, 'assign');
    let name = value;
    if (/^rol_[a-zA-Z0-9]+$/.test(value)) {
      const role = await this.external.getRoleById(value);
      if (!role || role.id !== value)
        throw new BadRequestException('Unknown role ID');
      name = role.name;
    }
    await this.change(actor, link.user.id, name, 'assign', subject);
  }

  // Serialize administrator decisions and recheck grants inside the write transaction.
  private async authorize(
    tx: Prisma.TransactionClient,
    actor: AuthorizationActor,
    target: string,
    operation: RoleOperation,
  ) {
    requireOperator(actor, target, operation);
    await tx.$queryRaw`SELECT id FROM "User" WHERE id IN (${actor.userId},${target}) ORDER BY id FOR UPDATE`;
    const operator = await tx.userRole.findFirst({
      where: {
        userId: actor.userId,
        deletedAt: null,
        user: { deletedAt: null, profileStatus: 'active' },
        role: {
          name: Role.SYSTEM_ADMIN,
          deletedAt: null,
          permissions: {
            some: {
              deletedAt: null,
              permission: { name: 'roles:' + operation, deletedAt: null },
            },
          },
        },
      },
    });
    if (!operator) throw new ForbiddenException();
    const account = await tx.user.findFirst({
      where: { id: target, deletedAt: null },
    });
    if (!account) throw new NotFoundException('Account not found');
    if (operation !== 'remove' && account.profileStatus !== 'active')
      throw new ForbiddenException();
  }

  async change(
    actor: AuthorizationActor,
    userId: string,
    value: string,
    operation: 'assign' | 'remove',
    subject?: string,
  ) {
    requireOperator(actor, userId, operation);
    const name = humanRole(value);
    const event = await this.db.$transaction(
      async (tx) => {
        await this.authorize(tx, actor, userId, operation);
        const links = await tx.userIdentity.findMany({
          where: { userId, ...activeIdentity() },
          select: { providerUserId: true },
        });
        if (
          subject !== undefined &&
          !links.some((l) => l.providerUserId === subject)
        )
          throw new NotFoundException('Identity changed');
        const role = await tx.role.findFirst({
          where: { name, deletedAt: null },
        });
        if (!role) throw new NotFoundException('Inactive role');
        const key = { roleId: role.id, userId };
        const previous = await tx.userRole.findUnique({
          where: { userId_roleId: key },
        });
        if (operation === 'assign') {
          if (previous)
            throw new BadRequestException('Role already assigned or disabled');
          await tx.userRole.create({ data: key });
        } else {
          if (!previous || previous.deletedAt)
            throw new BadRequestException('Role not assigned');
          if (
            name === Role.SYSTEM_ADMIN &&
            (await tx.userRole.count({
              where: {
                roleId: role.id,
                deletedAt: null,
                user: { profileStatus: 'active', deletedAt: null },
              },
            })) <= 1
          )
            throw new ForbiddenException('Last active system administrator');
          await tx.userRole.delete({ where: { userId_roleId: key } });
        }
        const log = await tx.auditLog.create({
          data: {
            userId: actor.userId,
            action: 'roles:' + operation,
            entityId: userId,
            details: { role: name, sync: 'pending' },
          },
        });
        return { id: log.id, subjects: links.map((l) => l.providerUserId) };
      },
      { isolationLevel: 'Serializable' },
    );
    let sync = 'pending';
    if (
      process.env.AUTH0_ROLE_WRITES_ENABLED === 'true' &&
      event.subjects.length
    ) {
      sync = await this.publish(userId, name, operation, event.subjects);
      await this.db.auditLog.create({
        data: {
          userId: actor.userId,
          action: 'roles:delivery',
          entityId: userId,
          details: { event: event.id, role: name, sync },
        },
      });
    }
    return {
      user: await new GetUserRolesUseCase(this.db).execute(userId),
      sync,
      roleName: name,
    };
  }

  // Remote I/O never holds a DB lock. An unresolved write needs reconciliation.
  private async publish(
    userId: string,
    name: RoleName,
    operation: 'assign' | 'remove',
    subjects: string[],
  ) {
    try {
      const remote = await this.external.getRoleByName(name);
      if (!remote || remote.name !== name) return 'pending';
      let delivered = 0;
      for (const providerUserId of subjects) {
        const where = {
          userId,
          providerUserId,
          ...activeIdentity(),
          user: { deletedAt: null },
        };
        if (!(await this.db.userIdentity.findFirst({ where }))) continue;
        const assigned = await this.db.userRole.findFirst({
          where: { userId, deletedAt: null, role: { name, deletedAt: null } },
        });
        if (Boolean(assigned) !== (operation === 'assign')) return 'pending';
        if (operation === 'assign')
          await this.external.assignRole(providerUserId, remote.id);
        else await this.external.removeRole(providerUserId, remote.id);
        delivered++;
      }
      return delivered === subjects.length ? 'delivered' : 'pending';
    } catch {
      return 'failed';
    }
  }

  // A remote snapshot can report drift but can never authorize local additions or revocations.
  async compare(actor: AuthorizationActor, userId: string) {
    requireOperator(actor, userId, 'sync');
    const where = {
      userId,
      ...activeIdentity(),
      isPrimary: true,
      linkedAt: null,
      user: { deletedAt: null, profileStatus: 'active' as const },
    };
    const primary = await this.db.$transaction(async (tx) => {
      await this.authorize(tx, actor, userId, 'sync');
      return tx.userIdentity.findFirst({ where });
    });
    if (!primary)
      throw new BadRequestException('Eligible original primary login required');
    try {
      const remote = await this.external.getUserRoles(primary.providerUserId);
      const differences = await this.db.$transaction(
        async (tx) => {
          await this.authorize(tx, actor, userId, 'sync');
          if (
            !(await tx.userIdentity.findFirst({
              where: {
                ...where,
                id: primary.id,
                providerUserId: primary.providerUserId,
              },
            }))
          )
            throw new BadRequestException('Primary identity changed');
          const local = await tx.userRole.findMany({
            where: { userId, deletedAt: null, role: { deletedAt: null } },
            include: { role: true },
          });
          const result = compareRoles(
            local.map((row) => row.role.name),
            remote,
          );
          await tx.auditLog.create({
            data: {
              userId: actor.userId,
              entityId: userId,
              action: 'roles:sync',
              details: result,
            },
          });
          return result;
        },
        { isolationLevel: 'Serializable' },
      );
      return {
        user: await new GetUserRolesUseCase(this.db).execute(userId),
        differences,
      };
    } catch (error) {
      await this.db.auditLog.create({
        data: {
          userId: actor.userId,
          entityId: userId,
          action: 'roles:sync-failed',
          details: { sync: 'pending' },
        },
      });
      if (
        error instanceof BadRequestException ||
        error instanceof ForbiddenException
      )
        throw error;
      throw new ServiceUnavailableException(
        'Role comparison failed. Local assignments preserved',
      );
    }
  }
}
