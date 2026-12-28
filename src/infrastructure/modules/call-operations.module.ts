import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { NotificationModule } from '../../interface/notification/notification.module';
import { CallRequestAccessPolicy } from '../../core/application/call-request/call-request-access.policy';
import { CallNotifications } from '../../core/application/call-request/call-notifications';
import {
  CALL_REQUEST_UNIT_OF_WORK,
  PrismaCallRequestUnitOfWork,
} from '../persistence/call-request/prisma-call-request.uow';
import {
  CreateCallRequestUseCase,
  GetCallRequestsUseCase,
  CancelCallUseCase,
  AssignProviderUseCase,
  ScheduleCallUseCase,
  RescheduleCallUseCase,
  UpdateCallLinkUseCase,
  StartCallUseCase,
  EndCallUseCase,
  MarkNoShowUseCase,
  GetSubscriberCallsUseCase,
  GetCallMinutesSummaryUseCase,
  GetProviderCallsUseCase,
  GetUpcomingCallsUseCase,
  CheckProviderAvailabilityUseCase,
  GetOverdueCallsUseCase,
  GetScheduledCallsUseCase,
  GetCallRequestByIdUseCase,
} from '../../core/application/call-request/use-cases/call-request.use-cases';
const operations = [
  CreateCallRequestUseCase,
  GetCallRequestsUseCase,
  CancelCallUseCase,
  AssignProviderUseCase,
  ScheduleCallUseCase,
  RescheduleCallUseCase,
  UpdateCallLinkUseCase,
  StartCallUseCase,
  EndCallUseCase,
  MarkNoShowUseCase,
  GetSubscriberCallsUseCase,
  GetCallMinutesSummaryUseCase,
  GetProviderCallsUseCase,
  GetUpcomingCallsUseCase,
  CheckProviderAvailabilityUseCase,
  GetOverdueCallsUseCase,
  GetScheduledCallsUseCase,
  GetCallRequestByIdUseCase,
];
// Routing depends on the same authorized commands without importing the routing-aware wrapper.
@Module({
  imports: [PrismaModule, NotificationModule],
  providers: [
    {
      provide: CALL_REQUEST_UNIT_OF_WORK,
      useClass: PrismaCallRequestUnitOfWork,
    },
    CallRequestAccessPolicy,
    CallNotifications,
    ...operations,
  ],
  exports: operations,
})
export class CallOperationsModule {}
