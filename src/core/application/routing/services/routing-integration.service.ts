import type { AuthorizationActor } from '../../auth/authorization-actor';
import { Injectable, Logger } from '@nestjs/common';
import { AutoAssignRequestUseCase } from '../use-cases/auto-assign.use-cases';
import type { AssignmentResult } from '../dto/routing-rule.dto';
import { RequestType } from '../../../domain/routing/value-objects/request-type.vo';

@Injectable()
export class RoutingIntegrationService {
  constructor(private readonly assign: AutoAssignRequestUseCase) {}
  // Only a trusted service worker may select automatically without a manual grant.
  autoAssignServiceRequest(actor: AuthorizationActor, id: string) {
    return this.assign.automateService(actor, id);
  }
  async autoAssignCallRequest(
    actor: AuthorizationActor,
    requestId: string,
  ): Promise<AssignmentResult> {
    try {
      return await this.assign.execute(actor, {
        requestId,
        requestType: RequestType.CALL,
      });
    } catch {
      Logger.warn(
        'Call remains pending routing review',
        RoutingIntegrationService.name,
      );
      return { success: false, requestId, reason: 'Routing unavailable' };
    }
  }
}
