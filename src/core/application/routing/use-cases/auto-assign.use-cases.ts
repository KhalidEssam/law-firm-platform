import { AssignProviderUseCase as AssignCall } from '../../call-request/use-cases/provider/assign-provider.use-case';
import { AssignProviderUseCase as AssignLitigation } from '../../litigation-case/use-cases/litigation-case.use-cases';
import { AssignToLawyerUseCase } from '../../legal-opinion/use-cases/assign-to-lawyer.use-case';
import { AssignConsultationToProviderUseCase } from '../../consultation/use-cases/status/assign-to-provider.use-case';
import { Inject, Injectable, BadRequestException } from '@nestjs/common';
import { type AuthorizationActor } from '../../auth/authorization-actor';
import { ServiceAssignmentUseCase } from './service-assignment.use-case';
import {
  requireRouting,
  requireAutomation,
  requireDispatch,
} from '../routing-access.policy';
import {
  type IRoutingRuleRepository,
  ROUTING_RULE_REPOSITORY,
} from '../ports/routing-rule.repository';
import {
  type IRoutingDataProvider,
  ROUTING_DATA_PROVIDER,
} from '../ports/routing-data-provider';
import { RoutingStrategy } from '../../../domain/routing/value-objects/routing-strategy.vo';
import { RequestType } from '../../../domain/routing/value-objects/request-type.vo';
import { validateRule } from './routing-rule.use-cases';
import type {
  AutoAssignRequestDto,
  AssignmentResult,
  ReassignRequestDto,
} from '../dto/routing-rule.dto';

@Injectable()
export class RoutingAssignments {
  constructor(
    private readonly consultation: AssignConsultationToProviderUseCase,
    private readonly opinion: AssignToLawyerUseCase,
    private readonly litigation: AssignLitigation,
    private readonly call: AssignCall,
    private readonly service: ServiceAssignmentUseCase,
  ) {}
  command(type: RequestType) {
    switch (type) {
      case RequestType.CONSULTATION:
        return this.consultation;
      case RequestType.LEGAL_OPINION:
        return this.opinion;
      case RequestType.LITIGATION:
        return this.litigation;
      case RequestType.CALL:
        return this.call;
      case RequestType.SERVICE:
        return this.service;
      default:
        throw new BadRequestException('Unknown request type');
    }
  }
}
@Injectable()
export class AutoAssignRequestUseCase {
  constructor(
    private readonly assignments: RoutingAssignments,
    @Inject(ROUTING_RULE_REPOSITORY)
    private readonly repo: IRoutingRuleRepository,
    @Inject(ROUTING_DATA_PROVIDER) private readonly data: IRoutingDataProvider,
  ) {}
  async execute(actor: AuthorizationActor, dto: AutoAssignRequestDto) {
    requireDispatch(actor, dto.requestType, false);
    return this.select(actor, dto, false);
  }
  async automateService(actor: AuthorizationActor, requestId: string) {
    requireAutomation(actor, RequestType.SERVICE);
    return this.select(
      actor,
      { requestId, requestType: RequestType.SERVICE },
      true,
    );
  }
  private select(
    actor: AuthorizationActor,
    { requestId, requestType }: AutoAssignRequestDto,
    automated: boolean,
  ): Promise<AssignmentResult> {
    return this.repo.transaction(async () => {
      const command = this.assignments.command(requestType);
      const current = automated
        ? await command.routingContext(actor, requestId, true)
        : await command.routingContext(actor, requestId);
      const rules = await this.repo.findActiveByRequestType(requestType);
      const rule = rules.find((r) => {
        validateRule(r);
        return r.matchesRequest({ requestType, ...current });
      });
      if (!rule)
        return {
          success: false,
          requestId,
          reason: 'No matching routing rule found for this request',
        };
      const result = {
        requestId,
        ruleId: rule.id,
        strategy: rule.routingStrategy,
      };
      if (!rule.supportsAutoAssignment())
        return {
          ...result,
          success: false,
          reason: 'Routing rule requires manual assignment',
        };
      const last = await this.repo.lockRule(rule);
      const available = await this.data.providers(requestType);
      const eligible = rule
        .getEligibleProviders(available)
        .filter((p) => p.id !== current.subscriberId);
      // Assignment targets are users. Multiple approved memberships must not increase a user's weight.
      const choices = [...new Map(eligible.map((p) => [p.id, p])).values()];
      const selected = rule.selectProvider(
        choices,
        choices.findIndex((p) => p.id === last),
      );
      if (!selected)
        return {
          ...result,
          success: false,
          reason: 'No eligible providers available for this request',
        };
      if (automated)
        await command.execute(
          actor,
          requestId,
          selected.id,
          false,
          undefined,
          true,
        );
      else await command.execute(actor, requestId, selected.id);
      if (rule.routingStrategy === RoutingStrategy.ROUND_ROBIN)
        await this.repo.advance(rule, selected.id);
      return { ...result, success: true, providerId: selected.id };
    });
  }
}
@Injectable()
export class ReassignRequestUseCase {
  constructor(private readonly assignments: RoutingAssignments) {}
  async execute(
    actor: AuthorizationActor,
    { requestId, requestType, newProviderId, reason }: ReassignRequestDto,
  ): Promise<AssignmentResult> {
    requireDispatch(actor, requestType, true);
    if (!reason?.trim() || reason.length > 500)
      throw new BadRequestException('Reassignment reason required');
    await this.assignments
      .command(requestType)
      .execute(actor, requestId, newProviderId, true, reason.trim());
    return { success: true, requestId, providerId: newProviderId };
  }
}
@Injectable()
export class GetProviderWorkloadUseCase {
  constructor(
    @Inject(ROUTING_DATA_PROVIDER) private readonly data: IRoutingDataProvider,
  ) {}
  execute(actor: AuthorizationActor) {
    requireRouting(actor, 'workload');
    return this.data.workload();
  }
}
@Injectable()
export class GetRoutingStatsUseCase {
  constructor(
    @Inject(ROUTING_RULE_REPOSITORY)
    private readonly repo: IRoutingRuleRepository,
  ) {}
  execute(actor: AuthorizationActor) {
    requireRouting(actor, 'statistics');
    return this.repo.statistics();
  }
}
