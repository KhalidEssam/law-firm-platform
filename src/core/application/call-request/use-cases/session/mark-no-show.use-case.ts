import { Injectable } from '@nestjs/common';
import type { AuthorizationActor } from '../../../auth/authorization-actor';
import { CallRequestAccessPolicy } from '../../call-request-access.policy';

@Injectable()
export class MarkNoShowUseCase {
  constructor(private readonly access: CallRequestAccessPolicy) {}

  execute(actor: AuthorizationActor, id: string) {
    return this.access.change(actor, id, { action: 'no-show' });
  }
}
