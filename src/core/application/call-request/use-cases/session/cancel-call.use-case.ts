import { Injectable } from '@nestjs/common';
import type { AuthorizationActor } from '../../../auth/authorization-actor';
import { CallRequestAccessPolicy } from '../../call-request-access.policy';
import type { CancelCallDto } from '../../dto';

@Injectable()
export class CancelCallUseCase {
  constructor(private readonly access: CallRequestAccessPolicy) {}

  execute(actor: AuthorizationActor, id: string, input: CancelCallDto) {
    return this.access.change(actor, id, { action: 'cancel', input });
  }
}
