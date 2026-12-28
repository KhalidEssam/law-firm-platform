import { Injectable } from '@nestjs/common';
import type { AuthorizationActor } from '../../../auth/authorization-actor';
import { CallRequestAccessPolicy } from '../../call-request-access.policy';
import type { RescheduleCallDto } from '../../dto';

@Injectable()
export class RescheduleCallUseCase {
  constructor(private readonly access: CallRequestAccessPolicy) {}

  execute(actor: AuthorizationActor, id: string, input: RescheduleCallDto) {
    return this.access.change(actor, id, { action: 'reschedule', input });
  }
}
