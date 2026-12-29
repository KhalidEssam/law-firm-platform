import { Role, Permission } from '../../authorization/catalog';
import { LocalGrants } from '../../auth/decorators/local-grants.decorator';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import type { AuthorizationActor } from '../../core/application/auth/authorization-actor';
// src/auth/roles/roles.controller.ts
import { ApiOperation } from '@nestjs/swagger';
import { Controller, Get, Post, Body } from '@nestjs/common';
import { IsString, IsNotEmpty } from 'class-validator';
import { AuthRoleService } from '../../core/application/auth/role.service';
import { Roles } from '../../auth/roles.decorator';
import { Permissions } from '../../auth/permissions.decorator';

// DTO for role assignment with validation
class AssignRoleDto {
  @IsString()
  @IsNotEmpty()
  userId: string;

  @IsString()
  @IsNotEmpty()
  role: string;
}

@LocalGrants(true)
@Controller('roles')
export class RolesController {
  constructor(private readonly authRoleService: AuthRoleService) {}

  @Get()
  @ApiOperation({ deprecated: true })
  @Roles(Role.SYSTEM_ADMIN, Role.ADMIN)
  @Permissions(Permission.ROLES_READ)
  listRoles() {
    return this.authRoleService.listRoles();
  }

  @Post('assign')
  @ApiOperation({ deprecated: true })
  @Roles(Role.SYSTEM_ADMIN)
  @Permissions(Permission.ROLES_ASSIGN)
  assignRole(
    @CurrentUser() actor: AuthorizationActor,
    @Body() body: AssignRoleDto,
  ) {
    return this.authRoleService.assignRole(actor, body.userId, body.role);
  }
}
