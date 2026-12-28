import { Injectable } from '@nestjs/common';
import type { AuthorizationActor } from '../../../auth/authorization-actor';
import { CallRequestAccessPolicy } from '../../call-request-access.policy';
import type { PageDto } from '../../dto';

@Injectable()
export class GetUpcomingCallsUseCase {
  constructor(private readonly access: CallRequestAccessPolicy) {}

  execute(actor: AuthorizationActor, id: string, input: PageDto) {
    return this.access.history(actor, id, 'upcoming', input);
  }
}
