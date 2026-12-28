import { Injectable } from '@nestjs/common';
import type { AuthorizationActor } from '../../../auth/authorization-actor';
import { CallRequestAccessPolicy } from '../../call-request-access.policy';
import type { DateRangeDto } from '../../dto';
export interface CallMinutesSummary {
  totalMinutes: number;
  billableMinutes: number;
}
@Injectable()
export class GetCallMinutesSummaryUseCase {
  constructor(private readonly access: CallRequestAccessPolicy) {}

  execute(actor: AuthorizationActor, id: string, input: DateRangeDto) {
    return this.access.minutes(actor, id, input);
  }
}
