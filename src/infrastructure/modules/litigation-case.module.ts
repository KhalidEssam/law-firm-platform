import { LitigationAccessPolicy } from '../../core/application/litigation-case/litigation-access.policy';
import { LitigationDocuments } from '../../core/application/litigation-case/litigation-documents';
// ============================================
// LITIGATION CASE MODULE
// Module Registration with All Dependencies
// ============================================

import { Module, forwardRef } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { MembershipModule } from './membership.module';
import { NotificationModule } from '../../interface/notification/notification.module';

// Controller
import { LitigationCaseController } from '../../interface/http/litigation-case.controller';

// Unit of Work
import {
  PrismaLitigationUnitOfWork,
  LITIGATION_UNIT_OF_WORK,
} from '../persistence/litigation-case/prisma-litigation.uow';

// Use Cases
import {
  CreateLitigationCaseUseCase,
  UpdateLitigationCaseUseCase,
  AssignProviderUseCase,
  SendQuoteUseCase,
  AcceptQuoteUseCase,
  MarkAsPaidUseCase,
  ActivateCaseUseCase,
  CloseCaseUseCase,
  CancelCaseUseCase,
  ProcessRefundUseCase,
  GetLitigationCaseUseCase,
  ListLitigationCasesUseCase,
  GetMyCasesUseCase,
  GetProviderCasesUseCase,
  GetLitigationStatisticsUseCase,
  DeleteLitigationCaseUseCase,
} from '../../core/application/litigation-case/use-cases/litigation-case.use-cases';

// Membership-Aware Use Cases
import {
  CreateLitigationWithMembershipUseCase,
  CheckLitigationQuotaUseCase,
  CloseLitigationWithUsageTrackingUseCase,
} from '../../core/application/litigation-case/use-cases/membership-aware-litigation.use-cases';

import { LitigationNotifications } from '../../core/application/litigation-case/use-cases/notification-aware-litigation.use-cases';

@Module({
  imports: [
    PrismaModule,
    forwardRef(() => MembershipModule), // Membership quota/usage integration
    forwardRef(() => NotificationModule), // Notification triggers integration
  ],
  controllers: [LitigationCaseController],
  providers: [
    LitigationAccessPolicy,
    LitigationNotifications,
    LitigationDocuments,
    {
      provide: LITIGATION_UNIT_OF_WORK,
      useClass: PrismaLitigationUnitOfWork,
    },

    // Use Cases
    CreateLitigationCaseUseCase,
    UpdateLitigationCaseUseCase,
    AssignProviderUseCase,
    SendQuoteUseCase,
    AcceptQuoteUseCase,
    MarkAsPaidUseCase,
    ActivateCaseUseCase,
    CloseCaseUseCase,
    CancelCaseUseCase,
    ProcessRefundUseCase,
    GetLitigationCaseUseCase,
    ListLitigationCasesUseCase,
    GetMyCasesUseCase,
    GetProviderCasesUseCase,
    GetLitigationStatisticsUseCase,
    DeleteLitigationCaseUseCase,

    // Membership-Aware Use Cases
    CreateLitigationWithMembershipUseCase,
    CheckLitigationQuotaUseCase,
    CloseLitigationWithUsageTrackingUseCase,
  ],
  exports: [
    LitigationDocuments,
    CreateLitigationCaseUseCase,
    UpdateLitigationCaseUseCase,
    AssignProviderUseCase,
    SendQuoteUseCase,
    AcceptQuoteUseCase,
    MarkAsPaidUseCase,
    ActivateCaseUseCase,
    CloseCaseUseCase,
    CancelCaseUseCase,
    ProcessRefundUseCase,
    GetLitigationCaseUseCase,
    ListLitigationCasesUseCase,
    GetMyCasesUseCase,
    GetProviderCasesUseCase,
    GetLitigationStatisticsUseCase,
    DeleteLitigationCaseUseCase,

    // Export membership-aware use cases
    CreateLitigationWithMembershipUseCase,
    CheckLitigationQuotaUseCase,
    CloseLitigationWithUsageTrackingUseCase,
  ],
})
export class LitigationCaseModule {}
