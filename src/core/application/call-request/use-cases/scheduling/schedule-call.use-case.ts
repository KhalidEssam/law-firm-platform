import { Injectable } from '@nestjs/common';
import type { AuthorizationActor } from '../../../auth/authorization-actor';
import { CallRequestAccessPolicy } from '../../call-request-access.policy';
import type { ScheduleCallDto } from '../../dto';

@Injectable()
export class ScheduleCallUseCase {
  constructor(private readonly access: CallRequestAccessPolicy) {}

  execute(actor: AuthorizationActor, id: string, input: ScheduleCallDto) {
    return this.access.change(actor, id, { action: 'schedule', input });
  }
}
