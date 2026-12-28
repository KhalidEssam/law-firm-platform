import { Injectable } from '@nestjs/common';
import type { AuthorizationActor } from '../../../auth/authorization-actor';
import { CallRequestAccessPolicy } from '../../call-request-access.policy';

@Injectable()
export class AssignProviderUseCase {
  constructor(private readonly access: CallRequestAccessPolicy) {}
  routingContext(actor: AuthorizationActor, id: string) {
    return this.access.routingContext(actor, id);
  }
  execute(
    actor: AuthorizationActor,
    id: string,
    target: string,
    reassign = false,
    reason?: string,
  ) {
    return this.access.change(actor, id, {
      action: reassign ? 'reassign' : 'assign',
      target,
      reason,
    });
  }
}
