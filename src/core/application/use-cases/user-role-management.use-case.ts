import { primaryProjection } from '../auth/identity-policy';
import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { canonicalRole } from '../../../authorization/catalog';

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
// USE CASE: Get User Roles
// ============================================

@Injectable()
export class GetUserRolesUseCase {
  constructor(private readonly prisma: PrismaService) {}

  async execute(userId: string): Promise<UserWithRolesDto> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        ...primaryProjection(),
        roles: {
          include: { role: true },
          where: { deletedAt: null, role: { deletedAt: null } },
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
          select: {
            permissions: {
              where: { deletedAt: null, permission: { deletedAt: null } },
            },
          },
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
      where: { name: canonicalRole(roleName) ?? '', deletedAt: null },
      include: {
        permissions: {
          include: { permission: true },
          where: { deletedAt: null, permission: { deletedAt: null } },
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
      where: { name: canonicalRole(roleName) ?? '', deletedAt: null },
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
          ...primaryProjection(),
          roles: {
            include: { role: true },
            where: { deletedAt: null, role: { deletedAt: null } },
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
