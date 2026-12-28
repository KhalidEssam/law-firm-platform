import { Injectable } from '@nestjs/common';
import type { AuthorizationActor } from '../../../auth/authorization-actor';
import { CallRequestAccessPolicy } from '../../call-request-access.policy';
import type { PageDto } from '../../dto';

@Injectable()
export class GetOverdueCallsUseCase {
  constructor(private readonly access: CallRequestAccessPolicy) {}

  execute(actor: AuthorizationActor, input: PageDto) {
    return this.access.overdue(actor, input);
  }
}
