import { Injectable } from '@nestjs/common';
import type { AuthorizationActor } from '../../../auth/authorization-actor';
import { CallRequestAccessPolicy } from '../../call-request-access.policy';
import type { GetCallRequestsQueryDto } from '../../dto';

@Injectable()
export class GetCallRequestsUseCase {
  constructor(private readonly access: CallRequestAccessPolicy) {}

  execute(actor: AuthorizationActor, input: GetCallRequestsQueryDto) {
    return this.access.list(actor, input);
  }
}
