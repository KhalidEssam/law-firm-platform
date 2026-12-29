import { AuthModule } from '../../auth/auth.module';
import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { Auth0Module } from '../persistence/auth0/auth0.module';
import { AdminRolesController } from '../../interface/http/admin-roles.controller';
import {
  GetUserRolesUseCase,
  ListRolesUseCase,
  ListPermissionsUseCase,
  GetRolePermissionsUseCase,
  GetUsersByRoleUseCase,
} from '../../core/application/use-cases/user-role-management.use-case';
import { NotificationModule } from '../../interface/notification/notification.module';

@Module({
  imports: [AuthModule, PrismaModule, Auth0Module, NotificationModule],
  controllers: [AdminRolesController],
  providers: [
    // Use Cases
    GetUserRolesUseCase,
    ListRolesUseCase,
    ListPermissionsUseCase,
    GetRolePermissionsUseCase,
    GetUsersByRoleUseCase,
  ],
  exports: [GetUserRolesUseCase, ListRolesUseCase],
})
export class AdminRolesModule {}
