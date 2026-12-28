import { Injectable } from '@nestjs/common';
import type { AuthorizationActor } from '../../../auth/authorization-actor';
import { CallRequestAccessPolicy } from '../../call-request-access.policy';
import type { ScheduledQueryDto } from '../../dto';

@Injectable()
export class GetScheduledCallsUseCase {
  constructor(private readonly access: CallRequestAccessPolicy) {}

  execute(actor: AuthorizationActor, input: ScheduledQueryDto) {
    return this.access.scheduled(actor, input);
  }
}
