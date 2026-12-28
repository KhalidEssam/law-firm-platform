import { Injectable } from '@nestjs/common';
import type { AuthorizationActor } from '../../../auth/authorization-actor';
import { CallRequestAccessPolicy } from '../../call-request-access.policy';
import type { EndCallDto } from '../../dto';

@Injectable()
export class EndCallUseCase {
  constructor(private readonly access: CallRequestAccessPolicy) {}

  execute(actor: AuthorizationActor, id: string, input: EndCallDto) {
    return this.access.change(actor, id, { action: 'end', input });
  }
}
