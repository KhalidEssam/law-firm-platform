import { Role, Permission } from '../../authorization/catalog';
import { AuthRoleService } from '../../core/application/auth/role.service';
import { LocalGrants } from '../../auth/decorators/local-grants.decorator';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import type { AuthorizationActor } from '../../core/application/auth/authorization-actor';
import { QueryInteger, OptionalField } from '../../common/request-validation';
import {
  Controller,
  Get,
  Post,
  Delete,
  Body,
  Param,
  Query,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiParam,
  ApiQuery,
} from '@nestjs/swagger';
import { IsString, IsNotEmpty } from 'class-validator';

import { Roles } from '../../auth/roles.decorator';
import { Permissions } from '../../auth/permissions.decorator';
import {
  GetUserRolesUseCase,
  ListRolesUseCase,
  ListPermissionsUseCase,
  GetRolePermissionsUseCase,
  GetUsersByRoleUseCase,
  UserWithRolesDto,
  RoleDto,
  PermissionDto,
} from '../../core/application/use-cases/user-role-management.use-case';
import { NotificationIntegrationService } from '../../core/application/notification/notification-integration.service';

// ============================================
// DTOs
// ============================================

export class AssignRoleDto {
  @IsString()
  @IsNotEmpty()
  roleName: string;
}

export class ListPermissionsQueryDto {
  @OptionalField()
  @IsString()
  category?: string;
}

export class ListUsersByRoleQueryDto {
  @OptionalField()
  @QueryInteger(1, 100)
  limit?: number = 20;

  @OptionalField()
  @QueryInteger(0, 100000)
  offset?: number = 0;
}

export class UserRolesResponseDto {
  differences?: { missingInAuth0: string[]; onlyInAuth0: string[] };
  user: UserWithRolesDto;
  message: string;
}

export class RolesListResponseDto {
  roles: RoleDto[];
  total: number;
}

export class PermissionsListResponseDto {
  permissions: PermissionDto[];
  total: number;
}

export class RolePermissionsResponseDto {
  role: RoleDto;
  permissions: PermissionDto[];
}

export class UsersByRoleResponseDto {
  users: UserWithRolesDto[];
  total: number;
  roleName: string;
}

// ============================================
// CONTROLLER
// ============================================

@ApiTags('Admin - Role Management')
@ApiBearerAuth()
@LocalGrants(true)
@Controller('admin/roles')
export class AdminRolesController {
  constructor(
    private readonly administration: AuthRoleService,
    private readonly getUserRoles: GetUserRolesUseCase,
    private readonly listRoles: ListRolesUseCase,
    private readonly listPermissions: ListPermissionsUseCase,
    private readonly getRolePermissions: GetRolePermissionsUseCase,
    private readonly getUsersByRole: GetUsersByRoleUseCase,
    private readonly notificationService: NotificationIntegrationService,
  ) {}

  // ============================================
  // ROLES LISTING
  // ============================================

  @Get()
  @Roles(Role.ADMIN, Role.SYSTEM_ADMIN)
  @Permissions(Permission.ROLES_READ)
  @ApiOperation({ summary: 'List all available roles' })
  @ApiResponse({ status: 200, description: 'List of roles' })
  async listAllRoles(): Promise<RolesListResponseDto> {
    const roles = await this.listRoles.execute();
    return {
      roles,
      total: roles.length,
    };
  }

  @Get('permissions')
  @Roles(Role.ADMIN, Role.SYSTEM_ADMIN)
  @Permissions(Permission.ROLES_READ)
  @ApiOperation({ summary: 'List all available permissions' })
  @ApiQuery({
    name: 'category',
    required: false,
    description: 'Filter by category',
  })
  @ApiResponse({ status: 200, description: 'List of permissions' })
  async listAllPermissions(
    @Query() query: ListPermissionsQueryDto,
  ): Promise<PermissionsListResponseDto> {
    const permissions = await this.listPermissions.execute(query.category);
    return {
      permissions,
      total: permissions.length,
    };
  }

  @Get(':roleName/permissions')
  @Roles(Role.ADMIN, Role.SYSTEM_ADMIN)
  @Permissions(Permission.ROLES_READ)
  @ApiOperation({ summary: 'Get permissions for a specific role' })
  @ApiParam({ name: 'roleName', description: 'Role name' })
  @ApiResponse({ status: 200, description: 'Role with its permissions' })
  async getRoleWithPermissions(
    @Param('roleName') roleName: string,
  ): Promise<RolePermissionsResponseDto> {
    return await this.getRolePermissions.execute(roleName);
  }

  @Get(':roleName/users')
  @Roles(Role.ADMIN, Role.SYSTEM_ADMIN)
  @Permissions(Permission.ROLES_READ)
  @ApiOperation({ summary: 'Get users who have a specific role' })
  @ApiParam({ name: 'roleName', description: 'Role name' })
  @ApiResponse({ status: 200, description: 'List of users with the role' })
  async getUsersWithRole(
    @Param('roleName') roleName: string,
    @Query() query: ListUsersByRoleQueryDto,
  ): Promise<UsersByRoleResponseDto> {
    const result = await this.getUsersByRole.execute(roleName, {
      limit: query.limit,
      offset: query.offset,
    });
    return {
      ...result,
      roleName,
    };
  }

  // ============================================
  // USER ROLE MANAGEMENT
  // ============================================

  @Get('users/:userId')
  @Roles(Role.ADMIN, Role.SYSTEM_ADMIN)
  @Permissions(Permission.ROLES_READ)
  @ApiOperation({ summary: 'Get roles for a specific user' })
  @ApiParam({ name: 'userId', description: 'User ID' })
  @ApiResponse({ status: 200, description: 'User with their roles' })
  async getUserRolesById(
    @Param('userId') userId: string,
  ): Promise<UserRolesResponseDto> {
    const user = await this.getUserRoles.execute(userId);
    return {
      user,
      message: `User has ${user.roles.length} role(s)`,
    };
  }

  @Post('users/:userId/assign')
  @Roles(Role.SYSTEM_ADMIN)
  @Permissions(Permission.ROLES_ASSIGN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Assign a role to a user (local DB only)' })
  @ApiParam({ name: 'userId', description: 'User ID' })
  @ApiResponse({ status: 200, description: 'Role assigned successfully' })
  @ApiResponse({ status: 400, description: 'User already has role' })
  @ApiResponse({ status: 404, description: 'User or role not found' })
  async assignRoleToUser(
    @CurrentUser() actor: AuthorizationActor,
    @Param('userId') userId: string,
    @Body() dto: AssignRoleDto,
  ): Promise<UserRolesResponseDto> {
    const {
      user,
      sync,
      roleName: canonical,
    } = await this.administration.change(actor, userId, dto.roleName, 'assign');

    // Send notification to user about the new role assignment
    await this.notificationService.notifyRoleAssigned({
      userId: user.id,
      userEmail: user.email,
      roleName: canonical,
    });

    return {
      user,
      message: `Role '${canonical}' assigned locally. Auth0 delivery ${sync}`,
    };
  }

  @Delete('users/:userId/roles/:roleName')
  @Roles(Role.SYSTEM_ADMIN)
  @Permissions(Permission.ROLES_REMOVE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Remove a role from a user (local DB only)' })
  @ApiParam({ name: 'userId', description: 'User ID' })
  @ApiParam({ name: 'roleName', description: 'Role name to remove' })
  @ApiResponse({ status: 200, description: 'Role removed successfully' })
  @ApiResponse({ status: 400, description: 'User does not have role' })
  @ApiResponse({ status: 404, description: 'User or role not found' })
  async removeRoleFromUser(
    @CurrentUser() actor: AuthorizationActor,
    @Param('userId') userId: string,
    @Param('roleName') roleName: string,
  ): Promise<UserRolesResponseDto> {
    const {
      user,
      sync,
      roleName: canonical,
    } = await this.administration.change(actor, userId, roleName, 'remove');

    // Send notification to user about the role removal
    await this.notificationService.notifyRoleRemoved({
      userId: user.id,
      userEmail: user.email,
      roleName: canonical,
    });

    return {
      user,
      message: `Role '${canonical}' removed locally. Auth0 delivery ${sync}`,
    };
  }

  @Post('users/:userId/sync')
  @Roles(Role.SYSTEM_ADMIN)
  @Permissions(Permission.ROLES_SYNC)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Compare Auth0 roles with local assignments' })
  @ApiParam({ name: 'userId', description: 'User ID' })
  @ApiResponse({ status: 200, description: 'Role comparison complete' })
  @ApiResponse({
    status: 400,
    description: 'User does not have Auth0 account linked',
  })
  @ApiResponse({ status: 404, description: 'User not found' })
  async syncUserRoles(
    @CurrentUser() actor: AuthorizationActor,
    @Param('userId') userId: string,
  ): Promise<UserRolesResponseDto> {
    const result = await this.administration.compare(actor, userId);
    return {
      ...result,
      message: 'Compared role assignments. Local roles unchanged',
    };
  }
}
