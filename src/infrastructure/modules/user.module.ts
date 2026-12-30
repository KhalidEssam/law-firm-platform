import { LoginMethodsController } from '../../interface/http/login-methods.controller';
import { Auth0SessionRevoker } from '../persistence/auth0/auth0-session-revoker';
import { LocalRevoker } from '../../auth/sessions/local-revoker';
import { sessionMode } from '../../auth/sessions/session.config';
import { IdentityLinkNoticeWorker } from '../persistence/auth/identity-link-notice.worker';
import { EmailNotificationSender } from '../../core/application/notification/email-notification.sender';
import { IdentityChallengeController } from '../../interface/http/identity-challenge.controller';
import { IdentityChallengeUseCase } from '../../core/application/auth/use-cases/identity-challenge.use-case';
import {
  IdentityChallengeStore,
  IdentityProofVerifier,
  IdentitySessionRevoker,
} from '../../core/application/auth/ports/identity-challenge.port';
import { PrismaIdentityChallengeStore } from '../persistence/auth/prisma-identity-challenge-store';
import { Auth0IdentityProofVerifier } from '../persistence/auth0/auth0-identity-proof-verifier';
import { IdentityStore } from '../../core/application/auth/ports/identity-store.port';
import { PrismaIdentityStore } from '../persistence/auth/prisma-identity-store';
import { Module } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { PrismaUserRepository } from '../persistence/user/prisma-user.repository';
import { PrismaOtpRepository } from '../persistence/user/prisma-otp.repository';
import { Auth0Service } from '../persistence/auth0/auth0.service';
import { WhatsAppService } from '../services/whatsapp/whatsapp.service';
import { SyncAuth0UserUseCase } from '../../core/application/use-cases/sync-auth0-user.use-case';
import { UserController } from '../../interface/http/users.controller';
import { UpdateUserProfileUseCase } from '../../core/application/use-cases/update-user-profile.usecase';
import { GetUserByIdUseCase } from '../../core/application/use-cases/get-user-by-id.use-case';
import { ListUsersUseCase } from '../../core/application/use-cases/get-all-users.use-case';
import { DeleteUserUseCase } from '../../core/application/use-cases/delete-user.use-case';
// import { HardDeleteUserUseCase } from '../../core/application/use-cases/hard-delete-user.use-case';

import { GetUserByEmailUseCase } from '../../core/application/use-cases/get-user-by-email.use-case';
import { GetUserByUsernameUseCase } from '../../core/application/use-cases/get-user-by-username.use-case';
import { GetUserByAuth0IdUseCase } from '../../core/application/use-cases/get-user-by-auth0.use-case';
import { VerifyEmailUseCase } from '../../core/application/use-cases/verify-email.use-case';
import { VerifyMobileUseCase } from '../../core/application/use-cases/verify-mobile.use-case';
import { UpdateProfileStatusUseCase } from '../../core/application/use-cases/update-profile-status.use-case';
import { RestoreUserUseCase } from '../../core/application/use-cases/restore-user.use-case';
import { SearchUsersUseCase } from '../../core/application/use-cases/search-user.use-case';
import { CheckEmailAvailabilityUseCase } from '../../core/application/use-cases/check-email-availability.use-case';
import { CheckUsernameAvailabilityUseCase } from '../../core/application/use-cases/check-username-availability.use-case';
import { SendMobileOtpUseCase } from '../../core/application/use-cases/send-mobile-otp.use-case';
import { VerifyMobileOtpUseCase } from '../../core/application/use-cases/verify-mobile-otp.use-case';
import {
  GetUserIdentitiesUseCase,
  SetPrimaryIdentityUseCase,
  UnlinkIdentityUseCase,
} from '../../core/application/use-cases/user-identities.use-case';
@Module({
  controllers: [
    UserController,
    IdentityChallengeController,
    LoginMethodsController,
  ],
  providers: [
    // Infrastructure dependencies
    PrismaService,
    Auth0Service,
    PrismaUserRepository,
    { provide: 'IUserRepository', useExisting: PrismaUserRepository },
    { provide: IdentityStore, useClass: PrismaIdentityStore },
    { provide: 'IOtpRepository', useClass: PrismaOtpRepository },
    { provide: 'IWhatsAppService', useClass: WhatsAppService },

    // Use Cases
    GetUserByIdUseCase,
    GetUserByEmailUseCase,
    GetUserByUsernameUseCase,
    GetUserByAuth0IdUseCase,
    ListUsersUseCase,
    UpdateUserProfileUseCase,
    VerifyEmailUseCase,
    VerifyMobileUseCase,
    UpdateProfileStatusUseCase,
    DeleteUserUseCase,
    RestoreUserUseCase,
    SearchUsersUseCase,
    SyncAuth0UserUseCase,
    CheckEmailAvailabilityUseCase,
    CheckUsernameAvailabilityUseCase,

    IdentityLinkNoticeWorker,
    EmailNotificationSender,
    IdentityChallengeUseCase,
    { provide: IdentityChallengeStore, useClass: PrismaIdentityChallengeStore },
    {
      provide: IdentitySessionRevoker,
      useClass: sessionMode ? LocalRevoker : Auth0SessionRevoker,
    },
    { provide: IdentityProofVerifier, useClass: Auth0IdentityProofVerifier },
    // Identity Management Use Cases
    GetUserIdentitiesUseCase,
    SetPrimaryIdentityUseCase,
    UnlinkIdentityUseCase,

    // Mobile OTP Use Cases
    SendMobileOtpUseCase,
    VerifyMobileOtpUseCase,
  ],
  exports: [
    'IUserRepository',
    'IOtpRepository',
    'IWhatsAppService',
    GetUserByIdUseCase,
    GetUserByAuth0IdUseCase,
    SyncAuth0UserUseCase,
  ],
})
export class UserModule {}
