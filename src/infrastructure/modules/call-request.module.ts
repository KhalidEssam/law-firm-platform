import { Module } from '@nestjs/common';
import { CallRequestController } from '../../interface/http/call-request.controller';
import { CallOperationsModule } from './call-operations.module';
import { MembershipModule } from './membership.module';
import { RoutingModule } from './routing.module';
import {
  CreateCallRequestWithMembershipUseCase,
  EndCallWithUsageTrackingUseCase,
  CheckCallQuotaUseCase,
} from '../../core/application/call-request/use-cases/membership';
import { CreateCallRequestWithRoutingUseCase } from '../../core/application/call-request/use-cases/routing';

const integrations = [
  CreateCallRequestWithMembershipUseCase,
  EndCallWithUsageTrackingUseCase,
  CheckCallQuotaUseCase,
  CreateCallRequestWithRoutingUseCase,
];
@Module({
  imports: [CallOperationsModule, MembershipModule, RoutingModule],
  controllers: [CallRequestController],
  providers: integrations,
  exports: [CallOperationsModule, ...integrations],
})
export class CallRequestModule {}
