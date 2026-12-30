// src/auth/auth.module.ts
import { Module } from '@nestjs/common';
import { PassportModule } from '@nestjs/passport';
import { JwtStrategy } from './jwt.strategy';
import { AuthDomainService } from './auth.service';
import { AuthRoleService } from '../core/application/auth/role.service';
import { Auth0Module } from '../infrastructure/persistence/auth0/auth0.module';
import { AuthRepository } from '../infrastructure/persistence/auth/auth.repository.impl';
import { ROLE_PROVIDER } from './role.provider';
import { Auth0RoleProvider } from '../infrastructure/persistence/auth0/auth0-role.provider';

import { IDENTITY_RESOLVER } from '../core/application/auth/ports/identity-resolver.port';
import { ResolveAuthenticatedUserUseCase } from '../core/application/auth/use-cases/resolve-authenticated-user.use-case';
import { PrismaIdentityResolver } from '../infrastructure/persistence/auth/prisma-identity-resolver';
import { PrismaModule } from '../prisma/prisma.module';
import { ApplicationSessions } from './sessions/application-sessions';
import { MutationController } from './sessions/customer-mutations';
import { SessionOidc } from './sessions/session-oidc';
import { SessionsController } from './sessions/sessions.controller';
import {
  CustomerController,
  CustomerWorkspace,
} from './sessions/customer-workspace';
import {
  SubmissionController,
  LegalServiceSubmissionService,
} from './sessions/legal-submissions';
import { CustomerOnboardingModule } from './onboarding/onboarding.module';
import { SupportTicketModule } from '../infrastructure/modules/support-ticket.module';
import {
  sessionMode,
  customerMode,
  mutationMode,
  submissionMode,
  enrollmentMode,
  assertSessionMode,
  SESSION_CONFIG,
  sessionConfig,
} from './sessions/session.config';

@Module({
  imports: [
    PassportModule.register({ defaultStrategy: 'jwt' }),
    Auth0Module,
    ...(sessionMode ? [SupportTicketModule] : []),
    ...(enrollmentMode ? [CustomerOnboardingModule] : []),
    PrismaModule,
  ],
  controllers: sessionMode
    ? [
        SessionsController,
        ...(submissionMode ? [SubmissionController] : []),
        ...(mutationMode ? [MutationController] : []),
        ...(customerMode ? [CustomerController] : []),
      ]
    : [],
  providers: [
    ...(submissionMode ? [LegalServiceSubmissionService] : []),
    ...(customerMode ? [CustomerWorkspace] : []),
    ...(sessionMode
      ? [
          ApplicationSessions,
          SessionOidc,
          { provide: SESSION_CONFIG, useFactory: sessionConfig },
        ]
      : []),
    JwtStrategy,
    ResolveAuthenticatedUserUseCase,
    { provide: IDENTITY_RESOLVER, useClass: PrismaIdentityResolver },
    AuthDomainService,
    AuthRoleService,
    { provide: 'IAuthRepository', useClass: AuthRepository },
    { provide: ROLE_PROVIDER, useClass: Auth0RoleProvider },
  ],
  exports: [
    IDENTITY_RESOLVER,
    AuthDomainService,
    AuthRoleService,
    ...(sessionMode ? [ApplicationSessions] : []),
  ],
})
export class AuthModule {
  constructor() {
    assertSessionMode();
  }
}
