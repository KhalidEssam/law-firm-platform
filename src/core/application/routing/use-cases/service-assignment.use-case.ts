import {
  BadRequestException,
  ForbiddenException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AuthorizationActor } from '../../auth/authorization-actor';
import { RequestType } from '../../../domain/routing/value-objects/request-type.vo';
import { requireAutomation, requireDispatch } from '../routing-access.policy';
import {
  ROUTING_DATA_PROVIDER,
  type IRoutingDataProvider,
} from '../ports/routing-data-provider';
import {
  ROUTING_RULE_REPOSITORY,
  type IRoutingRuleRepository,
} from '../ports/routing-rule.repository';

@Injectable()
export class ServiceAssignmentUseCase {
  constructor(
    @Inject(ROUTING_DATA_PROVIDER) private readonly data: IRoutingDataProvider,
    @Inject(ROUTING_RULE_REPOSITORY)
    private readonly repo: IRoutingRuleRepository,
  ) {}
  async routingContext(
    actor: AuthorizationActor,
    id: string,
    automated = false,
  ) {
    const row = await this.current(actor, id, false, automated);
    return { subscriberId: row.subscriberId, category: row.category };
  }
  private async current(
    actor: AuthorizationActor,
    id: string,
    reassign: boolean,
    automated: boolean,
  ) {
    if (automated && !reassign) {
      requireAutomation(actor, RequestType.SERVICE);
      if (!(await this.data.activeWorker(actor.userId)))
        throw new ForbiddenException();
    } else requireDispatch(actor, RequestType.SERVICE, reassign);
    const row = await this.data.service(id);
    if (!row) throw new NotFoundException();
    if (
      reassign
        ? !row.assignedProviderId ||
          !['assigned', 'in_progress'].includes(row.status)
        : row.assignedProviderId || row.status !== 'pending'
    )
      throw new ConflictException('Service request is not assignable');
    return row;
  }
  execute(
    actor: AuthorizationActor,
    id: string,
    providerId: string,
    reassign = false,
    reason?: string,
    automated = false,
  ) {
    return this.repo.transaction(async () => {
      const row = await this.current(actor, id, reassign, automated);
      if (
        providerId === row.subscriberId ||
        providerId === row.assignedProviderId ||
        (reassign && !reason?.trim())
      )
        throw new BadRequestException('Invalid service assignment');
      await this.data.recordServiceAssignment(
        row,
        providerId,
        actor.userId,
        reason,
      );
    });
  }
}
