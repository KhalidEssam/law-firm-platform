import { activeIdentity, primaryProjection } from '../auth/identity-policy';
import {
  Injectable,
  // Inject - unused
  NotFoundException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { Auth0Service } from '../../../infrastructure/persistence/auth0/auth0.service';

// ============================================
// INTERFACES / DTOs
// ============================================

export interface AssignRoleCommand {
  userId: string; // Internal user ID
  roleName: string; // Role name (e.g., 'admin', 'subscriber')
  syncToAuth0?: boolean; // Whether to sync to Auth0 (default: true)
}

export interface RemoveRoleCommand {
  userId: string;
  roleName: string;
  syncToAuth0?: boolean; // Whether to sync to Auth0 (default: true)
}

// ============================================
// HELPER: Role Name Conversion
// ============================================

/**
 * Convert local DB role name (underscores) to Auth0 format (spaces)
 * e.g., "system_admin" → "system admin"
 */
function localToAuth0RoleName(localName: string): string {
  return localName.replace(/_/g, ' ');
}

// Legacy User.auth0Id may refer to a revoked identity.
async function getActiveSubjects(
  prisma: PrismaService,
  userId: string,
): Promise<string[]> {
  const identities = await prisma.userIdentity.findMany({
    where: { userId, ...activeIdentity, user: { deletedAt: null } },
    select: { providerUserId: true },
  });
  return identities.map((link) => link.providerUserId);
}

async function isStillLinked(
  prisma: PrismaService,
  userId: string,
  subject: string,
) {
  return !!(await prisma.userIdentity.findFirst({
    where: {
      userId,
      providerUserId: subject,
      ...activeIdentity,
      user: { deletedAt: null },
    },
    select: { id: true },
  }));
}

export interface UserRoleDto {
  id: number;
  name: string;
  description: string | null;
  assignedAt: Date;
}

export interface RoleDto {
  id: number;
  name: string;
  description: string | null;
  permissionCount?: number;
}

export interface PermissionDto {
  id: number;
  name: string;
  description: string | null;
  category: string | null;
}

export interface UserWithRolesDto {
  id: string;
  email: string;
  username: string;
  fullName: string | null;
  auth0Id: string | null;
  roles: UserRoleDto[];
}

// ============================================
// USE CASE: Assign Role to User
// Local DB is the source of truth - syncs TO Auth0
// ============================================

@Injectable()
export class AssignUserRoleUseCase {
  private readonly logger = new Logger(AssignUserRoleUseCase.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auth0Service: Auth0Service,
  ) {}

  async execute(command: AssignRoleCommand): Promise<UserWithRolesDto> {
    const { userId, roleName, syncToAuth0 = true } = command;

    // Find user
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { roles: { include: { role: true } } },
    });

    if (!user) {
      throw new NotFoundException(`User not found: ${userId}`);
    }

    // Find role by name
    const role = await this.prisma.role.findUnique({
      where: { name: roleName },
    });

    if (!role) {
      throw new NotFoundException(`Role not found: ${roleName}`);
    }

    // Check if user already has this role
    const existingAssignment = await this.prisma.userRole.findUnique({
      where: {
        userId_roleId: {
          userId: user.id,
          roleId: role.id,
        },
      },
    });

    if (existingAssignment) {
      throw new BadRequestException(`User already has role: ${roleName}`);
    }

    // Assign role in local database first (DB is the source of truth)
    await this.prisma.userRole.create({
      data: {
        userId: user.id,
        roleId: role.id,
      },
    });

    this.logger.log(
      `Assigned role '${roleName}' to user ${userId} in local DB`,
    );

    // Sync TO Auth0 - sync to ALL user identities (account linking support)
    if (syncToAuth0) {
      const subjects = await getActiveSubjects(this.prisma, userId);

      if (subjects.length > 0) {
        try {
          // Try to find Auth0 role by name (try both underscore and space formats)
          let auth0Role = await this.auth0Service.getRoleByName(roleName);
          if (!auth0Role) {
            const auth0FormatName = localToAuth0RoleName(roleName);
            auth0Role = await this.auth0Service.getRoleByName(auth0FormatName);
          }

          if (auth0Role) {
            // Sync role to ALL user identities
            for (const subject of subjects) {
              try {
                if (!(await isStillLinked(this.prisma, userId, subject)))
                  continue;
                await this.auth0Service.assignRole(subject, auth0Role.id);
                this.logger.debug(
                  `Synced role '${auth0Role.name}' TO Auth0 for a connected login`,
                );
              } catch {
                this.logger.warn(`Failed to sync role to a connected login`);
              }
            }
          } else {
            this.logger.warn(
              `Auth0 role not found: ${roleName}, skipping Auth0 sync`,
            );
          }
        } catch (error) {
          this.logger.error(
            `Failed to sync role TO Auth0: ${error.message}`,
            error.stack,
          );
          // Don't throw - local DB is the source of truth, Auth0 sync is secondary
          this.logger.warn('Role assigned locally but Auth0 sync failed');
        }
      }
    }

    // Return updated user with roles
    const updatedUser = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        ...primaryProjection,
        roles: {
          include: { role: true },
          where: { deletedAt: null },
        },
      },
    });

    return this.mapToDto(updatedUser);
  }

  private mapToDto(user: any): UserWithRolesDto {
    return {
      id: user.id,
      email: user.email,
      username: user.username,
      fullName: user.fullName,
      auth0Id: user.deletedAt
        ? null
        : (user.identities[0]?.providerUserId ?? null),
      roles: user.roles.map((ur: any) => ({
        id: ur.role.id,
        name: ur.role.name,
        description: ur.role.description,
        assignedAt: ur.assignedAt,
      })),
    };
  }
}

// ============================================
// USE CASE: Remove Role from User
// Local DB is the source of truth - syncs TO Auth0
// ============================================

@Injectable()
export class RemoveUserRoleUseCase {
  private readonly logger = new Logger(RemoveUserRoleUseCase.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auth0Service: Auth0Service,
  ) {}

  async execute(command: RemoveRoleCommand): Promise<UserWithRolesDto> {
    const { userId, roleName, syncToAuth0 = true } = command;

    // Find user
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new NotFoundException(`User not found: ${userId}`);
    }

    // Find role by name
    const role = await this.prisma.role.findUnique({
      where: { name: roleName },
    });

    if (!role) {
      throw new NotFoundException(`Role not found: ${roleName}`);
    }

    // Check if user has this role
    const existingAssignment = await this.prisma.userRole.findUnique({
      where: {
        userId_roleId: {
          userId: user.id,
          roleId: role.id,
        },
      },
    });

    if (!existingAssignment) {
      throw new BadRequestException(`User does not have role: ${roleName}`);
    }

    // Remove role from local database first (DB is the source of truth)
    await this.prisma.userRole.delete({
      where: {
        userId_roleId: {
          userId: user.id,
          roleId: role.id,
        },
      },
    });

    this.logger.log(
      `Removed role '${roleName}' from user ${userId} in local DB`,
    );

    // Sync TO Auth0 - sync to ALL user identities (account linking support)
    if (syncToAuth0) {
      const subjects = await getActiveSubjects(this.prisma, userId);

      if (subjects.length > 0) {
        try {
          // Try to find Auth0 role by name (try both underscore and space formats)
          let auth0Role = await this.auth0Service.getRoleByName(roleName);
          if (!auth0Role) {
            const auth0FormatName = localToAuth0RoleName(roleName);
            auth0Role = await this.auth0Service.getRoleByName(auth0FormatName);
          }

          if (auth0Role) {
            // Remove role from ALL user identities
            for (const subject of subjects) {
              try {
                if (!(await isStillLinked(this.prisma, userId, subject)))
                  continue;
                await this.auth0Service.removeRole(subject, auth0Role.id);
                this.logger.debug(
                  `Removed role '${auth0Role.name}' FROM Auth0 for a connected login`,
                );
              } catch {
                this.logger.warn(
                  `Failed to remove role from a connected login`,
                );
              }
            }
          }
        } catch (error) {
          this.logger.error(
            `Failed to sync role removal TO Auth0: ${error.message}`,
            error.stack,
          );
          // Don't throw - local DB is the source of truth, Auth0 sync is secondary
          this.logger.warn('Role removed locally but Auth0 sync failed');
        }
      }
    }

    // Return updated user with roles
    const updatedUser = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        ...primaryProjection,
        roles: {
          include: { role: true },
          where: { deletedAt: null },
        },
      },
    });

    return this.mapToDto(updatedUser);
  }

  private mapToDto(user: any): UserWithRolesDto {
    return {
      id: user.id,
      email: user.email,
      username: user.username,
      fullName: user.fullName,
      auth0Id: user.deletedAt
        ? null
        : (user.identities[0]?.providerUserId ?? null),
      roles: user.roles.map((ur: any) => ({
        id: ur.role.id,
        name: ur.role.name,
        description: ur.role.description,
        assignedAt: ur.assignedAt,
      })),
    };
  }
}

// ============================================
// USE CASE: Get User Roles
// ============================================

@Injectable()
export class GetUserRolesUseCase {
  constructor(private readonly prisma: PrismaService) {}

  async execute(userId: string): Promise<UserWithRolesDto> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        ...primaryProjection,
        roles: {
          include: { role: true },
          where: { deletedAt: null },
        },
      },
    });

    if (!user) {
      throw new NotFoundException(`User not found: ${userId}`);
    }

    return {
      id: user.id,
      email: user.email,
      username: user.username,
      fullName: user.fullName,
      auth0Id: user.deletedAt
        ? null
        : (user.identities[0]?.providerUserId ?? null),
      roles: user.roles.map((ur) => ({
        id: ur.role.id,
        name: ur.role.name,
        description: ur.role.description,
        assignedAt: ur.assignedAt,
      })),
    };
  }
}

// ============================================
// USE CASE: List All Roles
// ============================================

@Injectable()
export class ListRolesUseCase {
  constructor(private readonly prisma: PrismaService) {}

  async execute(): Promise<RoleDto[]> {
    const roles = await this.prisma.role.findMany({
      where: { deletedAt: null },
      include: {
        _count: {
          select: { permissions: true },
        },
      },
      orderBy: { name: 'asc' },
    });

    return roles.map((role) => ({
      id: role.id,
      name: role.name,
      description: role.description,
      permissionCount: role._count.permissions,
    }));
  }
}

// ============================================
// USE CASE: List All Permissions
// ============================================

@Injectable()
export class ListPermissionsUseCase {
  constructor(private readonly prisma: PrismaService) {}

  async execute(category?: string): Promise<PermissionDto[]> {
    const permissions = await this.prisma.permission.findMany({
      where: {
        deletedAt: null,
        ...(category ? { category } : {}),
      },
      orderBy: [{ category: 'asc' }, { name: 'asc' }],
    });

    return permissions.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      category: p.category,
    }));
  }
}

// ============================================
// USE CASE: Get Role with Permissions
// ============================================

@Injectable()
export class GetRolePermissionsUseCase {
  constructor(private readonly prisma: PrismaService) {}

  async execute(
    roleName: string,
  ): Promise<{ role: RoleDto; permissions: PermissionDto[] }> {
    const role = await this.prisma.role.findUnique({
      where: { name: roleName },
      include: {
        permissions: {
          include: { permission: true },
          where: { deletedAt: null },
        },
      },
    });

    if (!role) {
      throw new NotFoundException(`Role not found: ${roleName}`);
    }

    return {
      role: {
        id: role.id,
        name: role.name,
        description: role.description,
      },
      permissions: role.permissions.map((rp) => ({
        id: rp.permission.id,
        name: rp.permission.name,
        description: rp.permission.description,
        category: rp.permission.category,
      })),
    };
  }
}

// ============================================
// USE CASE: Sync User Roles from Auth0
// ============================================

@Injectable()
export class SyncUserRolesFromAuth0UseCase {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth0Service: Auth0Service,
  ) {}

  async execute(userId: string): Promise<UserWithRolesDto> {
    // Find user
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new NotFoundException(`User not found: ${userId}`);
    }

    const primary = await this.prisma.userIdentity.findFirst({
      where: {
        userId,
        ...activeIdentity,
        isPrimary: true,
        user: { deletedAt: null },
      },
      select: { id: true, providerUserId: true, linkedAt: true },
    });
    if (primary?.linkedAt)
      throw new BadRequestException(
        'Explicitly linked logins cannot supply account roles',
      );
    if (!primary) {
      throw new BadRequestException(
        'User does not have an Auth0 account linked',
      );
    }

    // Get roles from Auth0
    const auth0Roles = await this.auth0Service.getUserRoles(
      primary.providerUserId,
    );

    // Get local roles that match Auth0 role names
    const roleNames = auth0Roles.map((r) => r.name);
    const localRoles = await this.prisma.role.findMany({
      where: { name: { in: roleNames } },
    });

    // Auth0 calls happen outside the lock. Discard results if the primary changed.
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
      const stillPrimary = await tx.userIdentity.findFirst({
        where: {
          id: primary.id,
          providerUserId: primary.providerUserId,
          linkedAt: null,
          userId,
          ...activeIdentity,
          isPrimary: true,
          user: { deletedAt: null },
        },
        select: { id: true },
      });
      if (!stillPrimary)
        throw new BadRequestException(
          'Primary identity changed during synchronization',
        );
      await tx.userRole.deleteMany({ where: { userId } });
      if (localRoles.length > 0) {
        await tx.userRole.createMany({
          data: localRoles.map((role) => ({ userId, roleId: role.id })),
        });
      }
    });

    // Return updated user with roles
    const updatedUser = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        ...primaryProjection,
        roles: {
          include: { role: true },
          where: { deletedAt: null },
        },
      },
    });

    return {
      id: updatedUser!.id,
      email: updatedUser!.email,
      username: updatedUser!.username,
      fullName: updatedUser!.fullName,
      auth0Id: updatedUser!.deletedAt
        ? null
        : (updatedUser!.identities[0]?.providerUserId ?? null),
      roles: updatedUser!.roles.map((ur) => ({
        id: ur.role.id,
        name: ur.role.name,
        description: ur.role.description,
        assignedAt: ur.assignedAt,
      })),
    };
  }
}

// ============================================
// USE CASE: Get Users by Role
// ============================================

@Injectable()
export class GetUsersByRoleUseCase {
  constructor(private readonly prisma: PrismaService) {}

  async execute(
    roleName: string,
    options?: { limit?: number; offset?: number },
  ): Promise<{ users: UserWithRolesDto[]; total: number }> {
    const role = await this.prisma.role.findUnique({
      where: { name: roleName },
    });

    if (!role) {
      throw new NotFoundException(`Role not found: ${roleName}`);
    }

    const { limit = 20, offset = 0 } = options || {};

    const [users, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where: {
          roles: {
            some: {
              roleId: role.id,
              deletedAt: null,
            },
          },
          deletedAt: null,
        },
        include: {
          ...primaryProjection,
          roles: {
            include: { role: true },
            where: { deletedAt: null },
          },
        },
        take: limit,
        skip: offset,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.user.count({
        where: {
          roles: {
            some: {
              roleId: role.id,
              deletedAt: null,
            },
          },
          deletedAt: null,
        },
      }),
    ]);

    return {
      users: users.map((user) => ({
        id: user.id,
        email: user.email,
        username: user.username,
        fullName: user.fullName,
        auth0Id: user.deletedAt
          ? null
          : (user.identities[0]?.providerUserId ?? null),
        roles: user.roles.map((ur) => ({
          id: ur.role.id,
          name: ur.role.name,
          description: ur.role.description,
          assignedAt: ur.assignedAt,
        })),
      })),
      total,
    };
  }
}
