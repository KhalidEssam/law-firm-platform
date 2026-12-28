import { OrganizationManagement } from '../persistence/provider/organization-management';
import { ProviderOfferings } from '../persistence/provider/provider-offerings';
import { OrganizationTransaction } from '../persistence/provider/organization-transaction';
import { ProviderDirectory } from '../persistence/provider/provider-directory';
// ============================================
// PROVIDER MODULE
// src/modules/provider/provider.module.ts
// ============================================

import { Module } from '@nestjs/common';

// Import PrismaModule and PrismaService
import { PrismaModule } from '../../prisma/prisma.module';
import { PrismaService } from '../../prisma/prisma.service';

// Controllers
import {
  ProviderProfileController,
  ProviderUserController,
  ProviderServiceController,
  ProviderScheduleController,
} from '../../interface/http/provider.controller';

// Repositories
import {
  PrismaProviderProfileRepository,
  PrismaProviderUserRepository,
} from '../../infrastructure/persistence/provider/prisma.repository';

@Module({
  imports: [PrismaModule], // ✅ Import PrismaModule
  controllers: [
    ProviderProfileController,
    ProviderUserController,
    ProviderServiceController,
    ProviderScheduleController,
  ],
  providers: [
    // ============================================
    // REPOSITORIES - Now inject PrismaService
    // ============================================
    {
      provide: 'PROVIDER_PROFILE_REPOSITORY',
      useFactory: (prisma: PrismaService) => {
        return new PrismaProviderProfileRepository(prisma);
      },
      inject: [PrismaService], // ✅ Inject PrismaService
    },
    {
      provide: 'PROVIDER_USER_REPOSITORY',
      useFactory: (prisma: PrismaService) => {
        return new PrismaProviderUserRepository(prisma);
      },
      inject: [PrismaService],
    },
    OrganizationTransaction,
    OrganizationManagement,
    ProviderDirectory,
    ProviderOfferings,
  ],
  exports: [
    'PROVIDER_PROFILE_REPOSITORY',
    'PROVIDER_USER_REPOSITORY',
    OrganizationTransaction,
    ProviderDirectory,
  ],
})
export class ProviderModule {}
